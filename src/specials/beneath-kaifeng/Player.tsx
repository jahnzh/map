import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { film } from './film';
import { clock, reservoirObservation, reservoirSwitch } from './timeline';
import { RecordPanel, Sources } from './Record';
import type { Evidence } from './stage';
import { annotate } from './labels';
import { useProjection, type Edition } from './useProjection';
import { useNarration } from './useNarration';
import { useStill } from './useStill';
import { description, stillCaption, stillEvidence, stillFile } from './stills';
import './player.css';

const { shots, total } = film;
const panels = { chapters: 'Chapters', record: 'Yellow River record', notes: 'Notes & sources' };
type Panel = keyof typeof panels;
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const linked = shots.find((s) => s.id === new URLSearchParams(location.search).get('chapter'));
const initial = linked?.start ?? 0;
const folio = (i: number) => String(i + 1).padStart(2, '0');
function frameAt(time: number) {
  const frame = film.at(time);
  const cues = frame.shot.cues;
  const cue = cues.reduce((i, c, n) => (c.at <= frame.p ? n : i), 0);
  return { ...frame, cue };
}

function sceneCaption({ shot, p, cue }: ReturnType<typeof frameAt>, still: boolean) {
  const label = still && stillCaption(shot.id, cue);
  if (label) return label;
  switch (shot.id) {
    case 'street':
      return shot.place + ' · ' + (p < shot.cues[2].at ? 'Today' : 'Below the street');
    case 'rivers':
      return 'Yellow River and Yangtze · Modern courses';
    case 'canal':
      return 'Ming grain corridor · 15th century · Approximate';
    case 'dujiangyan':
      return cue === 1 ? 'Min River · Chengdu Plain' : 'Min River · Dujiangyan';
    case 'siege':
      return p >= 0.55 ? 'Kaifeng · Separate excavations' : 'Kaifeng · 1642';
    case 'avulsion':
      return p >= 0.57 ? 'Yellow River · Northern course by 1900' : 'Yellow River · 1855 course change';
    case 'breach':
      return 'Yellow River · Huayuankou · ' + (p >= 0.85 ? '1947 return' : 'June 1938') + ' · Schematic';
    case 'return':
      return cue === 0 ? 'Kaifeng · Below the street' : 'Kaifeng · Today';
    case 'reservoir':
      return 'Yangtze · Three Gorges · Landsat · ' + reservoirObservation(p).date;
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

  const shot = shots[index];
  const extra = evidence ?? stillEvidence(shot.id);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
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
            Synthetic English narration · {clock(total)} · Scroll to scrub. Space to play or pause. Use ← and → to seek five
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
            <summary>Chapter transcript and scene descriptions</summary>
            {shot.cues.map((c, i) => (
              <button className="cue" key={c.at} onClick={() => jump(index, c.offset)}>
                <time>{clock(shot.start + c.offset)}</time>
                <span>
                  {c.text}
                  <small>{description(shot.id, i)}</small>
                </span>
              </button>
            ))}
          </details>
          <Sources items={[...shot.sources, ...(extra?.sources ?? [])]} />
          <p>
            Synthetic English voice · OpenAI Sound · Original visual reconstruction ·{' '}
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
  const [time, setTime] = useState(initial);
  const [playing, play] = useState(!motion.matches && !linked);
  const [panel, open] = useState<Panel>();
  const [edition, change] = useState<Edition>(motion.matches ? 'still' : 'auto');
  const [message, notify] = useState('');
  const pause = useCallback(() => play(false), []);
  const narration = useNarration(pause, notify);
  const { enabled, loading, advance: audioTime, hold, stop } = narration;
  const [revision, invalidate] = useState(0);
  const seek = useCallback((value: Parameters<typeof setTime>[0]) => {
    stop();
    invalidate((n) => n + 1);
    setTime(value);
  }, [stop]);
  const [size, resize] = useState(0);
  const subtitle = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const fallback = useCallback((reason: string) => {
    change('still');
    if (reason) notify(reason);
  }, []);
  const target = frameAt(time);
  const { index, shot } = target;
  const done = time >= total;
  const running = playing && !done && !panel;
  const { canvas, blend, frame, preparing, show } = useProjection(edition, time, running, size, revision, fallback);
  const active = edition !== 'still' && !!frame;
  const file = stillFile(shot.id, target.cue, target.p);
  const poster = useStill(active ? undefined : file, time);
  const projected = frame && (active || !poster.ready);
  const visibleTime =
    projected && frame ? frame.time : poster.ready || !poster.hasImage ? time : poster.previousTime;
  const visible = frameAt(visibleTime);
  // During a slow draw the previous image can outlive its chapter. Never
  // attach its place, year or pins to the incoming narrator's words.
  const sameChapter = visible.index === index;
  const caption = sceneCaption(visible, !projected);
  const spoken = enabled ? target : visible;
  const cue = spoken.shot.cues[spoken.cue];
  const waiting = active ? frame.time !== time : !poster.ready;
  const clockState = useRef({ advance: false, buffering: true, time });
  const intro = sameChapter && visibleTime < 5.5;
  const stillMode = edition === 'still' || (edition === 'auto' && !active);
  function changeEdition() {
    change(stillMode ? 'animation' : 'still');
    open(undefined);
  }
  function listen(fromStart: boolean) {
    if (fromStart || done) seek(0);
    void narration.listen();
    play(true);
  }
  function toggle() {
    if (enabled && (done || !playing)) return listen(false);
    if (done) seek(0);
    play(done || !playing);
  }
  function jump(i: number, offset = 0) {
    seek(shots[Math.min(shots.length - 1, Math.max(0, i))].start + offset);
    open(undefined);
  }
  function share() {
    const link = new URL(location.href);
    link.searchParams.set('chapter', shot.id);
    const url = link.href;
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
    function changed() {
      play(false);
      change(motion.matches ? 'still' : 'auto');
    }
    const observer = new ResizeObserver(() => resize((s) => s + 1));
    observer.observe(subtitle.current!.closest('main')!);
    motion.addEventListener('change', changed);
    return () => {
      observer.disconnect();
      motion.removeEventListener('change', changed);
    };
  }, []);
  useLayoutEffect(() => {
    // Silent playback waits for the picture. With narration the picture
    // and subtitles follow Web Audio, even during a decode or GPU stall.
    const buffering = loading || (!enabled && (preparing || waiting));
    clockState.current = { time, advance: running && !buffering, buffering };
    if (!running) hold();
    if (edition === 'still' && poster.ready && frame) show(undefined);
  }, [enabled, loading, hold, time, running, waiting, preparing, poster.ready, edition, frame, show, active]);
  useLayoutEffect(() => {
    const layer = labels.current!;
    const bottom = subtitle.current!.offsetTop;
    layer.style.maxHeight = bottom + 'px';
    poster.container.current!.style.setProperty('--caption', bottom + 'px');
    if (sameChapter && projected && frame) annotate(layer, frame.pins, visible.shot.id, innerWidth, innerHeight);
    else layer.replaceChildren();
  }, [frame, projected, sameChapter, visible.shot, cue, caption, size, poster.container]);
  useLayoutEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    function advance(now: number) {
      if (document.hidden || clockState.current.buffering) last = now;
      if (!document.hidden && clockState.current.advance && now - last >= 1000 / 32) {
        const elapsed = Math.min(0.5, (now - last) / 1000);
        const t = clockState.current.time;
        setTime(Math.min(total, enabled ? audioTime(t) : t + elapsed));
        last = now;
      }
      raf = requestAnimationFrame(advance);
    }
    raf = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(raf);
  }, [running, enabled, audioTime]);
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
  }, [panel, seek]);
  const title = done ? 'Replay' : playing ? 'Pause' : 'Play';
  return (
    <main className="film" aria-label="Beneath Kaifeng">
      <div
        className="poster"
        ref={poster.container}
        hidden={!!projected}
        aria-hidden="true"
        data-framed={stillFile(visible.shot.id, visible.cue, visible.p) !== 'street.webp' ? '' : undefined}
        data-shot={visible.shot.id}
      />
      <div className="stage" hidden={!projected} aria-hidden="true">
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
        <button
          className="listen"
          title="Play from the beginning with synthetic English narration"
          aria-label="Listen from start with synthetic English narration"
          onClick={() => listen(true)}
        >
          <Volume2 /> Listen from start
        </button>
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
        <div className="opening" style={{ opacity: Math.min(1, 5.5 - visibleTime) }}>
          <h1>
            Beneath <em>Kaifeng</em>
          </h1>
          <div>China and the rivers that shaped power</div>
        </div>
      )}
      {waiting && (!active || !running || Math.abs(visibleTime - time) > 0.5) && (
        <div className="loading" role="status">
          {poster.error ? (
            <>
              Image unavailable
              <button onClick={poster.retry}>Retry</button>
              <button onClick={() => open('notes')}>Read transcript</button>
            </>
          ) : (
            <>Loading · {shot.title}</>
          )}
        </div>
      )}
      <div ref={subtitle} className="subtitle" aria-live="polite" aria-atomic="true">
        <div className="slug" style={{ visibility: sameChapter ? 'visible' : 'hidden' }}>
          {caption}
          {!projected && ' · Still edition'}
          {visible.shot.id === 'reservoir' && visible.p >= reservoirSwitch && (
            <span className="overlap"> Dark jade · Water on both dates</span>
          )}
        </div>
        <p>{cue.text}</p>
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
          <button
            className="speaker"
            aria-label={enabled ? 'Mute narration' : 'Listen from current position'}
            title={enabled ? 'Mute narration' : 'Listen from current position'}
            onClick={() => (enabled ? narration.mute() : listen(false))}
          >
            {enabled ? <Volume2 /> : <VolumeX />}
            <span>{enabled ? 'Mute' : 'Narration'}</span>
          </button>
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
      <output>
        {loading
          ? 'Loading narration…'
          : message || (edition === 'animation' && !active ? 'Preparing animation…' : '')}
      </output>
      {panel && (
        <Drawer
          panel={panel}
          elapsed={time - shot.start}
          close={() => open(undefined)}
          jump={jump}
          index={index}
          evidence={active && !waiting ? frame.evidence : undefined}
          stillMode={stillMode}
          changeEdition={changeEdition}
        />
      )}
    </main>
  );
}
