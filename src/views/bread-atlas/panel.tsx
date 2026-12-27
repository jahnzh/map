import { useEffect, useState } from 'react';
import type { FeatureCollection, Point } from 'geojson';
import { dataUrl, fetchCachedJson, type ControlPanelProps, type ControlValues } from '../../lib/view-types';
import { peers } from './peers';
import './bread.css';

export const slug = 'bread-atlas';
export interface Bread {
  id: string; foodName: string; foodId: string; city: string; country: string; note: string;
  localName?: string; bakery?: string; grain?: string; leaven?: string; heat?: string; shape?: string;
  recipe?: string; hydration?: number; flourG?: string; waterG?: string;
  precision: string; sourceUrl: string; citation: string; checked: string;
  coordinateUrl: string; recipeUrl?: string; evidenceUrl?: string;
}
export type Atlas = FeatureCollection<Point, Bread>;
export const loadAtlas = () => fetchCachedJson<Atlas>(dataUrl(slug + '.geojson'));
const facets = {
  grain: 'Grain or base', leaven: 'Leavening', heat: 'Heat or oven',
  shape: 'Form or method', hydration: 'Hydration¹', kind: 'Location',
};
type Facet = keyof typeof facets;
const keys = Object.keys(facets) as Facet[];
export const reset = Object.fromEntries([...keys, 'record', 'food'].map(key => [key, '']));
const unknown = 'Unknown';
function value(row: Bread, key: Facet) {
  if (key === 'kind') return row.bakery ? 'Bakery' : 'Regional';
  if (key === 'hydration') return row.hydration ? row.hydration + '%' : unknown;
  return row[key] ?? unknown;
}
export function matches(row: Bread, controls: ControlValues, except?: Facet) {
  return (!controls.food || controls.food === row.foodId)
    && keys.every(k => k === except || !controls[k] || value(row, k) === controls[k]);
}

const views = import.meta.glob(['../fermentation-atlas/view.ts', '../microbial-world-of-food/view.ts'], { eager: true });
const installed = peers.filter(peer => `../${peer.slug}/view.ts` in views);

export function related(row: Bread) {
  return installed.filter(peer => peer.foods.includes(row.foodId))
    .map(({ slug: view, title }) => {
      const url = new URL(import.meta.env.BASE_URL, location.origin);
      url.search = new URLSearchParams({ view, food: row.foodId }).toString();
      return { label: row.foodName + ' · ' + title, url: url.href };
    });
}

export function Panel({ values, setControls, flyTo }: ControlPanelProps) {
  const [rows, setRows] = useState<Bread[]>([]);
  useEffect(() => {
    let active = true;
    loadAtlas().then(data => {
      if (active) setRows(data.features.map(f => f.properties)
        .sort((a, b) => a.foodName.localeCompare(b.foodName)));
    }).catch(() => {}); // Stage reports fetch failures.
    return () => { active = false; };
  }, []);
  const results = rows.filter(row => matches(row, values));
  const index = results.findIndex(row => row.id === values.record);
  const current = results[index];
  function step(delta: number) {
    const start = index < 0 && delta < 0 ? 0 : index;
    setControls({ record: results[(start + delta + results.length) % results.length].id });
  }
  return <div className="bread-panel">
    <div className="bread-nav">
      <strong aria-live="polite">{values.food ? results[0]?.foodName : 'Bread index'} · {results.length}</strong>
      <button onClick={() => { setControls(reset); flyTo(home); }}>Clear all</button>
    </div>
    <div className="bread-nav">
      <button aria-label="Previous bread" disabled={!results.length} onClick={() => step(-1)}>←</button>
      <select aria-label="Find a bread" value={current?.id ?? ''} onChange={e => setControls({ record: e.target.value })}>
        <option value="">Explore a bread…</option>
        {results.map(r => <option value={r.id} key={r.id}>{r.foodName} · {r.bakery ?? r.city}</option>)}
      </select>
      <button aria-label="Next bread" disabled={!results.length} onClick={() => step(1)}>→</button>
    </div>
    {current && <article aria-live="polite">
      <strong>{current.bakery ?? current.localName ?? current.foodName}</strong> · {current.city}
      <p>{current.note}</p>
      {current.hydration && <p>Example recipe · {current.waterG} g water / {current.flourG} g flour = {current.hydration}%</p>}
      <a href={current.sourceUrl} target="_blank" rel="noreferrer">Wikipedia · bread &amp; technique ↗</a>
      {related(current).map(link => <a key={link.url} href={link.url}>{link.label} →</a>)}
    </article>}
    <div className="bread-grid">
      {keys.map(k => {
        const options = [...new Set(rows.map(r => value(r, k)))].sort();
        const available = rows.filter(r => matches(r, values, k));
        return <label key={k}>{facets[k]}
          <select value={String(values[k])} onChange={e => setControls({ [k]: e.target.value, record: '' })}>
            <option value="">All ({available.length})</option>
            {options.map(opt => {
              const count = available.filter(r => value(r, k) === opt).length;
              return <option key={opt} value={opt} disabled={!count}>{opt} ({count})</option>;
            })}
          </select>
        </label>;
      })}
    </div>
    <small>¹ Water by flour weight in one recipe. Unknown means this atlas lacks evidence. Filters describe examples, not regional rules.</small>
  </div>;
}

export const home = { center: [32, 28] as [number, number], zoom: 1.6 };
