import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { film } from './film';

const url = import.meta.env.BASE_URL + 'beneath-kaifeng/narration-en.mp3?cut=4';

// All chapters seek into one decoded track.
// Only the active source is disposable. All playback shares one audio clock.
export function useNarration(pause: () => void, notify: (message: string) => void) {
  const [enabled, enable] = useState(false);
  const [ready, setReady] = useState(false);
  const context = useRef<AudioContext | undefined>(undefined);
  const buffer = useRef<AudioBuffer | undefined>(undefined);
  const request = useRef<AbortController | undefined>(undefined);
  const source = useRef<{ node: AudioBufferSourceNode; origin: number } | undefined>(undefined);

  // Only a deliberate pause holds a sample position. Seeking discards it.
  const held = useRef<number | undefined>(undefined);
  const stop = useCallback(() => {
    held.current = undefined;
    source.current?.node.stop();
    source.current = undefined;
  }, []);

  const hold = useCallback(() => {
    const current = source.current;
    if (!current) return;
    held.current = Math.min(film.total, current.node.context.currentTime - current.origin);
    current.node.stop();
    source.current = undefined;
  }, []);

  const mute = useCallback(() => {
    request.current?.abort();
    request.current = undefined;
    stop();
    enable(false);
  }, [stop]);

  useLayoutEffect(() => {
    function hide() {
      if (!request.current) return;
      hold();
      pause();
    }
    function visibility() {
      if (document.hidden) hide();
    }
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      request.current?.abort();
      request.current = undefined;
      stop();
      void context.current?.close();
      context.current = undefined;
    };
  }, [pause, stop, hold]);

  // Called directly from a user gesture, before any network operation.
  async function listen() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    function fail() {
      if (request.current !== controller) return;
      mute();
      pause();
      notify('Narration unavailable · Tap the speaker to retry');
    }
    const timer = window.setTimeout(fail, 20000);
    enable(true);
    setReady(false);
    try {
      const audio = (context.current ??= new AudioContext({ sampleRate: 24000 }));
      audio.onstatechange = () => {
        if (request.current === controller && audio.state !== 'running') {
          hold();
          pause();
        }
      };
      await audio.resume();
      if (request.current !== controller) return;
      if (!buffer.current) {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw Error();
        const decoded = await audio.decodeAudioData(await response.arrayBuffer());
        if (Math.abs(decoded.duration - film.total) > 0.15) throw Error();
        if (request.current !== controller) return;
        buffer.current = decoded;
      }
      setReady(true);
    } catch {
      fail();
    } finally {
      clearTimeout(timer);
    }
  }

  const advance = useCallback((time: number) => {
    const audio = context.current;
    if (!audio || audio.state !== 'running' || !buffer.current) return time;
    if (!source.current) {
      const offset = held.current ?? time;
      held.current = undefined;
      if (offset >= film.total) return film.total;
      const node = audio.createBufferSource();
      node.buffer = buffer.current;
      node.connect(audio.destination);
      const now = audio.currentTime;
      // Let the decoded track run through every edit, including slow frames.
      node.start(now, offset);
      source.current = { node, origin: now - offset };
    }
    return Math.min(film.total, audio.currentTime - source.current.origin);
  }, []);

  return { enabled, loading: enabled && !ready, listen, mute, stop, hold, advance };
}
