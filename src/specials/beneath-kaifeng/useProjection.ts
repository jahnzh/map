import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Reply, RequestFrame } from './projection.worker';
import type { Pin } from './labels';
import type { Evidence } from './stage';

export type Edition = 'auto' | 'animation' | 'still';

function present(canvas: HTMLCanvasElement, image: ImageBitmap) {
  if (canvas.width !== image.width) canvas.width = image.width;
  if (canvas.height !== image.height) canvas.height = image.height;
  const surface = canvas.getContext('bitmaprenderer');
  if (surface) surface.transferFromImageBitmap(image);
  else {
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    image.close();
  }
}

export function useProjection(
  edition: Edition,
  time: number,
  running: boolean,
  size: number,
  revision: number,
  fallback: (reason: string) => void,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const blend = useRef<HTMLCanvasElement>(null);
  const [frame, show] = useState<{ time: number; pins: Pin[]; evidence: Evidence }>();
  const [preparing, setPreparing] = useState(false);
  const submit = useRef<() => void>(undefined);
  const latest = useRef({ time, running, revision, fallback });
  useLayoutEffect(() => {
    latest.current = { time, running, revision, fallback };
    submit.current?.();
  }, [time, running, size, revision, fallback]);

  useEffect(() => {
    if (edition === 'still') {
      setPreparing(false);
      return;
    }
    const force = edition === 'animation';
    let worker: Worker;
    try {
      worker = new Worker(new URL('./projection.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      latest.current.fallback('Animation unavailable');
      return;
    }
    let pending = false;
    let lastFrame = 0;
    let slowFrames = 0;
    let timeout = 0;
    let stopped = false;
    function stop(reason: string) {
      if (stopped) return;
      stopped = true;
      latest.current.fallback(reason);
    }
    // Only one draw can be outstanding. A drag replaces the queued target,
    // so obsolete frames can never replace a more recent image or caption.
    let submittedRevision = 0;
    function draw() {
      if (pending || stopped) return;
      const { time, running } = latest.current;
      const width = innerWidth,
        height = innerHeight;
      if (!width || !height) return;
      pending = true;
      if (!running || submittedRevision !== latest.current.revision) {
        lastFrame = 0;
        slowFrames = 0;
      }
      submittedRevision = latest.current.revision;
      timeout = window.setTimeout(() => stop('Slow animation · Switched to stills'), force ? 8000 : 3000);
      worker.postMessage({
        kind: 'draw',
        time,
        running,
        width,
        height,
        ratio: devicePixelRatio,
      } satisfies RequestFrame);
    }
    worker.onerror = () => stop('Animation unavailable');
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      clearTimeout(timeout);
      if (data.kind === 'still') return stop(force ? 'Animation unavailable' : '');
      if (data.kind === 'ready') {
        setPreparing(true);
        submit.current = draw;
        draw();
        return;
      }
      if (data.kind !== 'frame') return;
      pending = false;
      if (
        stopped ||
        // During playback the clock may outrun every draw. Present completed
        // frames in order, but never one from before a seek or paused target.
        submittedRevision !== latest.current.revision ||
        (!latest.current.running && data.time !== latest.current.time) ||
        data.width !== innerWidth ||
        data.height !== innerHeight
      ) {
        data.image.close();
        data.outgoing?.close();
        draw();
        return;
      }
      const now = performance.now();
      // GPU and compositor stalls may delay the next request even though
      // the worker returns quickly. Measure the whole frame interval.
      const measuring = latest.current.running && !document.hidden;
      const gap = measuring && lastFrame ? now - lastFrame : 0;
      slowFrames = gap > 700 ? slowFrames + 4 : gap > 180 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      lastFrame = measuring ? now : 0;
      present(canvas.current!, data.image);
      if (data.outgoing) present(blend.current!, data.outgoing);
      else if (blend.current!.style.opacity && blend.current!.style.opacity !== '0') {
        // Release the last full-size dissolve bitmap during the long cuts.
        blend.current!.width = 0;
      }
      canvas.current!.parentElement!.style.setProperty('--pin-opacity', String(data.labelOpacity));
      blend.current!.style.opacity = String(data.opacity);
      // Commit the date, pins and bitmap before the next browser paint.
      flushSync(() => {
        show({ time: data.time, pins: data.pins, evidence: data.evidence });
        setPreparing(false);
      });
      if (data.time !== latest.current.time) draw();
      if (slowFrames >= (force ? 7 : 5)) stop('Slow animation · Switched to stills');
    };
    // A cold graphics driver can stall the compositor even from a worker.
    // Give the controls and the opening illustration the first paint.
    let paint: PerformanceObserver | undefined;
    let started = false;
    function start() {
      if (started || stopped) return;
      started = true;
      clearTimeout(timeout);
      paint?.disconnect();
      worker.postMessage({
        kind: 'start',
        force,
        low:
          matchMedia('(pointer: coarse)').matches ||
          navigator.hardwareConcurrency <= 4 ||
          ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4,
      });
      timeout = window.setTimeout(() => stop('Animation unavailable'), 12000);
    }
    if (
      !force &&
      typeof PerformanceObserver !== 'undefined' &&
      PerformanceObserver.supportedEntryTypes?.includes('paint')
    ) {
      paint = new PerformanceObserver((list) => {
        if (list.getEntriesByName('first-contentful-paint').length) start();
      });
      paint.observe({ type: 'paint', buffered: true });
    } else start();
    return () => {
      stopped = true;
      paint?.disconnect();
      submit.current = undefined;
      clearTimeout(timeout);
      worker.onmessage = null;
      worker.postMessage({ kind: 'close' });
      // Bound teardown even when a driver stops responding.
      window.setTimeout(() => worker.terminate(), 250);
    };
  }, [edition]);
  return { canvas, blend, frame, preparing, show };
}
