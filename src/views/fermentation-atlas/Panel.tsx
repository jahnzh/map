import { useEffect, useState } from 'react';
import { dataUrl, fetchCachedJson, type ControlPanelProps } from '../../lib/view-types';
import { camera, link, load, matches, palette, relatedFoods, reset, slug, type Entry, type Tradition } from './atlas';
import './atlas.css';

// Only offer sibling links when the build contains the view AND its snapshot
// confirms the same food ID. No network probes for absent views.
const siblings = import.meta.glob(['../bread-atlas/view.ts', '../microbial-world-of-food/view.ts'], { eager: true });
function Related({ entry, entries }: { entry: Tradition; entries: Entry[] }) {
  const [targets, setTargets] = useState<ReturnType<typeof relatedFoods>>([]);
  useEffect(() => {
    let active = true;
    Promise.all(Object.keys(siblings).map(async path => {
      const id = path.split('/')[1];
      try {
        const data = await fetchCachedJson<{ features: { properties: { foodId: string; foodName: string } }[] }>(dataUrl(id + '.geojson'));
        return relatedFoods(id, entry, data.features);
      } catch {
        return [];
      }
    })).then(ids => { if (active) setTargets(ids.flat()); });
    return () => { active = false; };
  }, [entry]);

  const peers = new Map(entries.map(e => e.properties)
    .filter(p => p.foodId !== entry.foodId && p.process === entry.process)
    .sort((a, b) => Number(b.substrate === entry.substrate) - Number(a.substrate === entry.substrate))
    .map(p => [p.foodId, p.foodName]));
  return <div className="fa-related">
    {targets.map(({ view, foodId, foodName }) => <a key={view + foodId} href={link(view, foodId)}>{foodName} in {view === 'bread-atlas' ? 'Bread Atlas' : 'Microbial World of Food'} ↗</a>)}
    <span>Also in {entry.process.toLowerCase()}</span>
    {[...peers].slice(0, 2).map(([id, name]) => <a key={id} href={link(slug, id)}>{name} ↗</a>)}
  </div>;
}

export function Panel({ values, setControls, flyTo }: ControlPanelProps) {
  const [entries, setEntries] = useState<Entry[]>([]);
  useEffect(() => {
    let active = true;
    load().then(data => { if (active) setEntries(data.features); }).catch(() => {}); // stage reports failures
    return () => { active = false; };
  }, []);
  const results = matches(entries, values);
  const selected = results.find(e => e.id === values.selection);
  const p = selected?.properties;
  const nearby = results.filter(e => e.properties.place === p?.place);
  function visit(entry: Entry) {
    setControls({ selection: entry.properties.recordId });
    flyTo(camera(entry));
  }
  function step(direction: number) {
    const i = selected ? results.indexOf(selected) : direction > 0 ? -1 : 0;
    visit(results[(i + direction + results.length) % results.length]);
  }
  const filters = [
    ['process', 'Process', 'All traditions'],
    ['timeGroup', 'Time unit', 'Any duration'],
  ] as const;

  return <div className="fa-panel">
    <div className="fa-line">
      <strong aria-live="polite">{values.food ? entries.find(e => e.properties.foodId === values.food)?.properties.foodName : 'Traditions'} · {results.length}</strong>
      <button onClick={() => { setControls(reset); flyTo({ center: [31, 24], zoom: 1.96 }); }}>Clear all</button>
    </div>
    {p && <article style={{ borderColor: palette[p.substrate] }}>
      <div className="fa-line"><b>{p.foodName}</b><span>{p.place}</span></div>
      {p.localName !== p.foodName && <div>{p.localName}</div>}
      <small>{p.ingredients} · {p.process}</small>
      <p>{p.context}</p>
      <strong>{p.duration ?? 'Duration unknown'}</strong>
      {p.producer && <p>Documented maker · {p.producer}</p>}
      {nearby.length > 1 && <div className="fa-neighbours">{nearby.map(e =>
        <button key={e.id} aria-pressed={e === selected} onClick={() => visit(e)}>{e.properties.foodName}</button>)}</div>}
      <Related key={p.recordId} entry={p} entries={entries} />
      {!values.food && <a href={link(slug, p.foodId)}>Focus this food</a>}
      <button onClick={e => {
        const box = e.currentTarget.closest('aside')?.querySelector('.feature-box');
        box?.querySelector('a')?.focus({ preventScroll: true });
        box?.scrollIntoView();
      }}>Sources ↓</button>
    </article>}
    <div className="fa-nav">
      <button aria-label="Previous tradition" disabled={!results.length} onClick={() => step(-1)}>←</button>
      <select aria-label="Visit a tradition" value={p?.recordId ?? ''} onChange={e => {
        const item = results.find(r => r.id === e.target.value);
        if (item) visit(item);
      }}>
        <option value="" disabled>{results.length ? 'Visit a tradition…' : 'No matches'}</option>
        {[...results].sort((a,b) => a.properties.foodName.localeCompare(b.properties.foodName)).map(({ properties: r }) =>
          <option key={r.recordId} value={r.recordId}>{r.foodName} · {r.place}</option>)}
      </select>
      <button aria-label="Next tradition" disabled={!results.length} onClick={() => step(1)}>→</button>
    </div>
    <input type="search" aria-label="Search foods, producers and places" placeholder="Food, local name, maker or place…" value={String(values.query)}
      onChange={e => setControls({ food: '', query: e.target.value, selection: '' })} />
    <div className="fa-chips" role="group" aria-label="Main substrate">
      {Object.entries(palette).map(([name, color]) =>
        <button key={name} aria-pressed={values.substrate === name}
          onClick={() => setControls({ food: '', substrate: values.substrate === name ? '' : name, selection: '' })}>
          <i style={{ background: color }} />{name}
        </button>)}
    </div>
    <div className="fa-filters">{filters.map(([key, title, all]) => <label key={key}>{title}
      <select value={String(values[key])} onChange={e => setControls({ food: '', [key]: e.target.value, selection: '' })}>
        <option value="">{all}</option>
        {[...new Set(entries.map(e => e.properties[key]))].sort().map(v => <option key={v}>{v}</option>)}
      </select>
    </label>)}</div>
    <small>Time follows the cited stage and unit. Unknown means no clear time was recorded here. Select a numbered ring to browse foods sharing a place.</small>
  </div>;
}
