import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  Link2,
  List,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { film, bridgeSeconds, isMap } from './film';
import { clock, reservoirObservation } from './timeline';
import { RecordPanel, Sources } from './Record';
import type { Evidence, buildStage } from './stage';
import './player.css';

const { shots, total } = film;
const panels = { chapters: 'Chapters', record: 'Yellow River record', notes: 'Notes & sources' };
type Panel = keyof typeof panels;
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const initial = shots.find((s) => s.id === new URLSearchParams(location.search).get('chapter'))?.start ?? 0;
const folio = (i: number) => String(i + 1).padStart(2, '0');
const still = (id: string) => import.meta.env.BASE_URL + 'beneath-kaifeng/stills/' + id;

function sceneCaption(shot: (typeof shots)[number], p: number, still: boolean) {
  switch (shot.id) {
    case 'street':
      return shot.place + ' · ' + (p < shot.cues[2].at ? 'Today' : 'Below the street');
    case 'rivers':
      return 'Yellow River and Yangtze · Modern courses';
    case 'canal':
      return 'Ming grain corridor · 15th century · Approximate';
    case 'siege':
      if (still) return 'Kaifeng · 1642 · City wall';
      return p >= 0.55 ? 'Kaifeng · Separate excavations' : 'Kaifeng · 1642';
    case 'avulsion':
      return still || p >= 0.57
        ? 'Yellow River · Northern course by 1900'
        : 'Yellow River · 1855 course change';
    case 'breach':
      return (
        'Huayuankou · ' +
        (still ? '1938 diversion' : p >= 0.85 ? '1947 return' : 'June 1938') +
        ' · Schematic'
      );
    case 'reservoir':
      return 'Three Gorges · Landsat · Near dam · ' + reservoirObservation(p).date;
    default:
      return shot.place + ' · ' + shot.date;
  }
}

function Drawer({
  panel,
  elapsed,
  close,
  index,
  jump,
  evidence,
  stillMode,
  changeEdition,
}: {
  panel: Panel;
  elapsed: number;
  close: () => void;
  index: number;
  jump: (i: number, offset?: number) => void;
  evidence?: Evidence;
  stillMode: boolean;
  changeEdition: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [extra, setExtra] = useState(evidence);
  const shot = shots[index];
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    if (panel === 'notes' && !extra) {
      void import('./stage').then((m) => setExtra(m.stillEvidence(index))).catch(console.warn);
    }
  }, [panel, index, extra]);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-labelledby="drawer-title"
      onClick={(e) => {
        if (e.target === ref.current && e.clientX < ref.current!.getBoundingClientRect().left) close();
      }}
    >
      <header>
        <h2 id="drawer-title">{panels[panel]}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {panel === 'chapters' ? (
        <>
          <p>
            Silent · {clock(total)} · Scroll to scrub. Space to play or pause. Use ← and → to seek five
            seconds, Page Up and Page Down to change chapters.
          </p>
          <button className="edition" onClick={changeEdition}>
            {stillMode ? 'Try animated edition' : 'Switch to still edition'}
          </button>
          {shots.map((s, i) => (
            <button
              key={s.id}
              className="entry"
              aria-current={i === index ? 'step' : undefined}
              onClick={() => jump(i)}
            >
              <span>{folio(i)}</span>
              <div>
                {s.title}
                <small>
                  {s.place} · {s.date}
                </small>
              </div>
              <time>{clock(s.start)}</time>
            </button>
          ))}
        </>
      ) : panel === 'record' ? (
        <RecordPanel index={index} elapsed={elapsed} jump={jump} />
      ) : (
        <>
          <h3>
            {folio(index)} / {shot.title}
          </h3>
          <p>
            {shot.place} · {shot.date}
          </p>
          <p>{shot.note}</p>
          {extra?.note && (
            <>
              <h3>What the scene shows</h3>
              <p>{extra.note}</p>
            </>
          )}
          <details>
            <summary>Chapter transcript</summary>
            {shot.cues.map((c) => (
              <button className="cue" key={c.at} onClick={() => jump(index, c.at * shot.duration)}>
                <time>{clock(shot.start + c.at * shot.duration)}</time>
                {c.text}
              </button>
            ))}
          </details>
          <Sources items={[...shot.sources, ...(extra?.sources ?? [])]} />
          <p>
            Original visual reconstruction ·{' '}
            <a href={import.meta.env.BASE_URL + 'three-license.txt'} target="_blank" rel="noopener">
              Three.js license
            </a>
          </p>
        </>
      )}
    </dialog>
  );
}

export function Player() {
  const [time, seek] = useState(initial);
  const [playing, play] = useState(!motion.matches);
  const [panel, open] = useState<Panel>();
  const [status, setStatus] = useState<'loading' | 'ready' | 'still'>(motion.matches ? 'still' : 'loading');
  const [message, notify] = useState('');
  const [atlasReady, setAtlasReady] = useState(false);
  const [size, resize] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const blend = useRef<HTMLCanvasElement>(null);
  const subtitle = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const stage = useRef<ReturnType<typeof buildStage> | null>(null);
  const preferAnimation = useRef(false);
  const credits = useRef<Partial<Record<string, Evidence>>>({});
  const { index, shot, p } = film.at(time);
  const imageId = shot.id === 'reservoir' ? reservoirObservation(p).image : shot.id;
  const done = time >= total;
  const needsAtlas =
    isMap(shot.id) || (shot.end - time < bridgeSeconds(shot.id) && isMap(shots[index + 1]?.id));
  const ready = status === 'ready' && (!needsAtlas || atlasReady);
  const caption = sceneCaption(shot, p, !ready);
  const running = playing && !done && !panel && (ready || status === 'still');
  const cue = shot.cues.reduce((current, c) => (c.at <= p ? c : current));
  const intro = index === 0 && time < 5.5;
  function toggle() {
    if (done) seek(0);
    play(done || !playing);
  }
  function jump(i: number, offset = 0) {
    seek(shots[Math.min(shots.length - 1, Math.max(0, i))].start + offset);
    open(undefined);
  }
  function share() {
    const url = location.href;
    const fallback = () => window.prompt('Copy chapter link', url);
    if (!navigator.clipboard) fallback();
    else void navigator.clipboard.writeText(url).then(() => notify('Chapter link copied'), fallback);
  }
  useEffect(() => {
    const url = new URL(location.href);
    if (index) url.searchParams.set('chapter', shot.id);
    else url.searchParams.delete('chapter');
    history.replaceState(history.state, '', url);
    document.title = shot.title + ' · Beneath Kaifeng';
  }, [index, shot]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => notify(''), 2200);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    const lost = () => {
      setStatus('still');
      play(false);
    };
    const changed = () => {
      play(false);
      setStatus((current) => (motion.matches ? 'still' : current === 'still' ? 'loading' : current));
    };
    const el = canvas.current!;
    const observer = new ResizeObserver(() => resize((s) => s + 1));
    observer.observe(el.closest('main')!);
    el.addEventListener('webglcontextlost', lost);
    motion.addEventListener('change', changed);
    return () => {
      el.removeEventListener('webglcontextlost', lost);
      motion.removeEventListener('change', changed);
      observer.disconnect();
    };
  }, []);
  const stillMode = status === 'still';
  useEffect(() => {
    if (!stillMode) return;
    const next = shots[index + 1];
    if (!next) return;
    const upcoming =
      shot.id === 'reservoir'
        ? ['reservoir-1993', 'reservoir', next.id]
        : [next.id === 'reservoir' ? 'reservoir-1993' : next.id];
    for (const id of upcoming) {
      const image = new Image();
      image.src = still(id) + '.webp';
    }
  }, [stillMode, index, shot]);
  useEffect(() => {
    if (stillMode) return;
    let live = true;
    void import('./stage')
      .then((m) => {
        if (!live) return;
        stage.current = m.buildStage(canvas.current!, blend.current!, labels.current!);
        setStatus('ready');
        return m.prepareMaps().then(() => {
          if (live) setAtlasReady(true);
        });
      })
      .catch((error) => {
        console.warn(error);
        if (live) setStatus('still');
      });
    return () => {
      live = false;
      stage.current?.dispose();
      stage.current = null;
    };
  }, [stillMode]);
  useLayoutEffect(() => {
    if (ready && labels.current && subtitle.current) {
      labels.current.style.maxHeight = subtitle.current.offsetTop + 'px';
    }
  }, [cue, caption, ready, size]);
  useLayoutEffect(() => {
    if (!ready || !stage.current) return;
    try {
      const { note, sources } = stage.current.render(time, running);
      credits.current[shot.id] = { note, sources };
    } catch (error) {
      console.warn(error);
      setStatus('still');
    }
  }, [ready, time, size, shot, running]);
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    let last = performance.now();
    let stalls = 0;
    function advance() {
      const now = performance.now();
      if (document.hidden) last = now;
      // Don't queue more GPU work while the previous frame is in flight.
      // The controls remain available and a slow frame can't skip a cue.
      if (stage.current?.busy() && now - last < 1500) {
        frame = requestAnimationFrame(advance);
        return;
      }
      // A slow first shader compile alone should never opt a viewer out.
      // Preserve the current cue on a prolonged stall and allow a manual retry.
      if (!stillMode && !preferAnimation.current && now - last >= 1000 / 32) {
        stalls = now - last > 700 ? stalls + 1 : 0;
        if (stalls >= 2) {
          setStatus('still');
          notify('Slow playback · Stills on. Retry animation in Chapters.');
          return;
        }
      }
      if (now - last >= 1000 / 32) {
        const elapsed = Math.min(0.5, (now - last) / 1000);
        seek((t) => Math.min(total, t + elapsed));
        last = now;
      }
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [running, stillMode]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (panel || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (e.key === ' ' && !target.closest('button,a')) toggle();
      else if (e.key === 'PageUp') jump(index - 1);
      else if (e.key === 'PageDown') jump(index + 1);
      else if (e.key === 'Home') seek(0);
      else if (e.key === 'End') {
        play(false);
        seek(total);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        seek((t) => Math.max(0, Math.min(total, t + (e.key === 'ArrowLeft' ? -5 : 5))));
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  useEffect(() => {
    if (panel) return;
    function scroll(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
      play(false);
      seek((t) => Math.min(total, Math.max(0, t + pixels / 65)));
    }
    window.addEventListener('wheel', scroll, { passive: true });
    return () => window.removeEventListener('wheel', scroll);
  }, [panel]);
  const title = done ? 'Replay' : playing ? 'Pause' : 'Play';
  return (
    <main className="film" aria-label="Beneath Kaifeng">
      {!ready && (
        <img
          key={imageId}
          className="still"
          data-shot={shot.id}
          data-map={isMap(shot.id) ? '' : undefined}
          alt=""
          src={still(imageId) + '.webp'}
        />
      )}
      <div className="stage" hidden={!ready} aria-hidden="true">
        <canvas ref={canvas} />
        <canvas ref={blend} />
        <div className="annotations" ref={labels} />
      </div>
      <header>
        <a href="?catalog=open" aria-label="Return to map catalog">
          <ArrowLeft />
          <span>Catalog</span>
        </a>
        <div className="mast">Beneath Kaifeng</div>
        <button aria-label={panels.record} onClick={() => open('record')}>
          <ChartColumn />
          <span>River record</span>
        </button>
        <button aria-label={panels.notes} onClick={() => open('notes')}>
          <BookOpen />
          <span>Sources</span>
        </button>
        <button aria-label="Copy chapter link" onClick={share}>
          <Link2 />
        </button>
      </header>
      {intro && (
        <div className="opening" style={{ opacity: Math.min(1, 5.5 - time) }}>
          <h1>
            Beneath <em>Kaifeng</em>
          </h1>
          <div>China and the rivers that shaped power</div>
        </div>
      )}
      <div ref={subtitle} className="subtitle">
        <div className="slug">
          {caption}
          {stillMode && ' · Still edition'}
        </div>
        <p aria-live="polite" aria-atomic="true">
          {cue.text}
        </p>
      </div>
      <footer>
        <div className="rail">
          <div style={{ width: (time / total) * 100 + '%' }} />
          {shots.slice(1).map((s) => (
            <i key={s.id} style={{ left: (s.start / total) * 100 + '%' }} />
          ))}
          <input
            type="range"
            aria-label="Film time"
            aria-valuetext={clock(time) + ' · ' + shot.title}
            min="0"
            max={total}
            step="0.01"
            value={time}
            onChange={(e) => {
              play(false);
              seek(e.target.valueAsNumber);
            }}
          />
        </div>
        <nav aria-label="Playback">
          <button aria-label={title} title={title} onClick={toggle}>
            {done ? <RotateCcw /> : playing ? <Pause /> : <Play />}
          </button>
          <time>
            {clock(time)} / {clock(total)}
          </time>
          <button aria-label="Previous chapter" disabled={!index} onClick={() => jump(index - 1)}>
            <ChevronLeft />
          </button>
          <button
            className="chapters"
            aria-label={'Chapters · ' + shot.title}
            onClick={() => open('chapters')}
          >
            <List />
            <span>{folio(index)}</span>
            <strong>{shot.title}</strong>
          </button>
          <button
            aria-label="Next chapter"
            disabled={index === shots.length - 1}
            onClick={() => jump(index + 1)}
          >
            <ChevronRight />
          </button>
        </nav>
      </footer>
      <output>{message}</output>
      {panel && (
        <Drawer
          panel={panel}
          elapsed={time - shot.start}
          close={() => open(undefined)}
          jump={jump}
          index={index}
          evidence={credits.current[shot.id]}
          stillMode={stillMode}
          changeEdition={() => {
            play(false);
            preferAnimation.current = stillMode;
            setStatus(stillMode ? 'loading' : 'still');
            open(undefined);
          }}
        />
      )}
    </main>
  );
}
