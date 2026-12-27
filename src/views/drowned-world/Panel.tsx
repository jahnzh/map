import { useEffect, useRef, useState } from 'react';
import type { ControlPanelProps } from '../../lib/view-types';
import { relief } from './data';
import { levelAt, stepAt, minimum, maximum } from './model';
import './panel.css';

export function metres(value: number) {
  return (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toLocaleString('en-US') + ' m';
}

export function Panel({ values, setControls }: ControlPanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Awaited<ReturnType<typeof relief>>>();
  useEffect(() => {
    // The shared sidebar can retain the preceding view's scroll position.
    panel.current?.closest('.sidebar-scroll')?.scrollTo(0, 0);
    let active = true;
    relief().then(result => { if (active) setData(result); }).catch(() => {}); // mount reports errors
    return () => { active = false; };
  }, []);
  const level = Number(values.level);
  const water = data && Math.round(data.water(level) * 100) / 100;
  const frame = useRef(0);
  useEffect(() => {
    // Only bookmarks set the level outside move(). Listen on their container
    // so the coast, shading, map and inspector can be used mid-transition.
    const bookmarks = panel.current?.closest('.sidebar-scroll')?.querySelector('.bookmarks');
    const interrupt = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('.bookmark-btn')) {
        cancelAnimationFrame(frame.current);
      }
    };
    bookmarks?.addEventListener('click', interrupt, true);
    return () => {
      cancelAnimationFrame(frame.current);
      bookmarks?.removeEventListener('click', interrupt, true);
    };
  }, []);
  function move(m: number, animate = false) {
    cancelAnimationFrame(frame.current);
    if (!animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setControls({ level: Math.max(minimum, Math.min(maximum, m)) });
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, now - start) / 320);
      setControls({ level: Math.round(level + (m - level) * t * t * (3 - 2 * t)) });
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }
  return <div ref={panel} className="drowned-panel">
    <button className="dw-inspect" onClick={event => {
      event.currentTarget.closest('.sidebar-scroll')?.querySelector('.feature-box')?.scrollIntoView({ block: 'start' });
    }}>See sampled elevation ↓</button>
    <div className="dw-row">
      <label htmlFor="dw-level">Sea level</label>
      <button disabled={level === minimum} onClick={() => move(level - 1)}>−1 m</button>
      <strong>{metres(level)}</strong>
      <button disabled={level === maximum} onClick={() => move(level + 1)}>+1 m</button>
    </div>
    <input type="range" id="dw-level" min={-400} max={400} step="any" value={stepAt(level)}
      aria-valuetext={metres(level)} onChange={e => move(levelAt(+e.target.value))}
      onKeyDown={e => {
        const delta: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 100, PageDown: -100 };
        if (delta[e.key]) {
          e.preventDefault();
          move(level + delta[e.key]);
        }
      }} />
    <div className="dw-row dw-scale"><span>−11 km</span><span>0</span><span>+9 km</span></div>
    <div className="dw-row dw-presets">
      {([['Abyss', -5000], ['Shelves', -120], ['Present', 0], ['High water', 1000]] as const).map(([name, m]) =>
        <button key={name} aria-pressed={level === m} onClick={() => move(m, true)}>{name}<small>{metres(m)}</small></button>)}
    </div>
    {water !== undefined && <>
      <div className="dw-row" role="status"><b>Water {water.toFixed(2)}%</b><b>Land {(100 - water).toFixed(2)}%</b></div>
      <div className="dw-bar"><div style={{ width: water + '%' }} /></div>
    </>}
    <label className="dw-row"><span>Present coast · 0 m</span>
      <input type="checkbox" checked={!!values.coast} onChange={e => setControls({ coast: e.target.checked })} />
    </label>
    <label className="dw-row">Relief shading ×{Number(values.relief).toFixed(1)}
      <input type="range" min={0} max={2} step={0.1} value={+values.relief} onChange={e => setControls({ relief: +e.target.value })} />
    </label>
    <p>Water covers every sample at or below the slider, even isolated basins. Areas use latitude weights. The map smooths between samples spaced 10′ apart. Tap to inspect the sample in that cell.</p>
  </div>;
}
