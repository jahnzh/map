import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { nextStill } from './stills';

const base = import.meta.env.BASE_URL + 'beneath-kaifeng/stills/';

function load(file: string, retry = 0) {
  const image = new Image();
  image.decoding = 'async';
  image.className = 'still';
  image.alt = '';
  image.src = base + file + (retry ? '?retry=' + retry : '');
  return image;
}

export function useStill(file: string | undefined, time: number) {
  const container = useRef<HTMLDivElement>(null);
  const [shown, display] = useState<{ file: string; image: HTMLImageElement; time: number }>();
  const [failed, fail] = useState<string>();
  const [retry, attempt] = useState<{ file: string; count: number }>();
  const next = useRef<{ file: string; image: HTMLImageElement }>(undefined);
  const last = useRef({ file, time });
  const requested = useRef({ file, time });
  const ready = !!file && shown?.file === file;
  useLayoutEffect(() => {
    requested.current = { file, time };
    if (ready) last.current = requested.current;
  }, [ready, file, time]);
  useLayoutEffect(() => {
    if (shown) container.current!.replaceChildren(shown.image);
  }, [shown]);
  useEffect(() => {
    fail(undefined);
    if (!file || ready) return;
    let live = true;
    const image =
      next.current?.file === file ? next.current.image : load(file, retry?.file === file ? retry.count : 0);
    next.current = undefined;
    const timer = window.setTimeout(() => {
      if (live) fail(file);
    }, 10000);
    image
      .decode()
      .then(() => {
        if (live && requested.current.file === file) {
          fail(undefined);
          display({ file, image, time: requested.current.time });
        }
      })
      .catch(() => {
        if (live) fail(file);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      live = false;
      clearTimeout(timer);
      if (!image.complete) image.removeAttribute('src');
    };
  }, [file, ready, retry]);
  const upcoming = file && ready ? nextStill(time, file) : undefined;
  useEffect(() => {
    if (!upcoming) return;
    const image = load(upcoming);
    next.current = { file: upcoming, image };
    void image.decode().catch(() => {
      if (next.current?.image === image) next.current = undefined;
    });
  }, [upcoming]);
  return {
    container,
    ready,
    hasImage: !!shown,
    previousTime: shown && last.current.file !== shown.file ? shown.time : last.current.time,
    error: !!file && failed === file,
    retry: () => {
      if (file) attempt((prev) => ({ file, count: (prev?.count ?? 0) + 1 }));
    },
  };
}
