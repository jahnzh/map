import { Photos } from '../../lib/food-photos/Photos';
import { RegionalNotes, AtlasDownloads, Glossary } from '../../lib/AtlasSources';
import { useEffect, useRef, useState } from 'react';
import { dataUrl, fetchCachedJson, type ControlPanelProps } from '../../lib/view-types';
import { regionalLinks, sameAssociation, uniqueLinks, type PeerFood } from '../../lib/atlas-evidence';
import { peers } from './peers';
import './bread.css';

import { displayName, registrationLabel, facets, keys, predicate, reset, value, type Atlas, type Bread } from './index';
export { predicate, reset, type Bread } from './index';

export const slug = 'bread-atlas';

function countsFor(rows: Bread[], key: Parameters<typeof value>[1]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const label = value(row, key);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
}

export async function loadAtlas(): Promise<Atlas> {
  const { parts } = await fetchCachedJson<{ parts: number }>(dataUrl(slug + '.json'));
  const chunks = await Promise.all(Array.from({ length: parts }, (_, i) =>
    fetchCachedJson<Atlas>(dataUrl(slug + (i ? '-' + i : '') + '.geojson'))));
  return { type: 'FeatureCollection', features: chunks.flatMap(chunk => chunk.features) };
}

const views = import.meta.glob(['../fermentation-atlas/view.ts', '../microbial-world-of-food/view.ts'], { eager: true });
const installed = peers.filter(peer => `../${peer.slug}/view.ts` in views);

let links: Promise<void> | undefined;
const enabled = new Map<string, PeerFood[]>();
export function checkLinks() {
  return links ??= Promise.all(installed.map(async peer => {
    try {
      const data = await fetchCachedJson<{ features: { properties: PeerFood }[] }>(dataUrl(peer.slug + '.geojson'));
      enabled.set(peer.slug, data.features.map(f => f.properties));
    } catch { /* Peer data is optional. */ }
  })).then(() => {});
}

export function related(row: Bread) {
  return installed.filter(peer => peer.foods.includes(row.foodId) && enabled.get(peer.slug)?.some(p => p.foodName === row.foodName && sameAssociation(row, p)))
    .map(({ slug: view, title }) => {
      const url = new URL(import.meta.env.BASE_URL, location.origin);
      url.search = new URLSearchParams({ view, food: row.foodId }).toString();
      return { label: row.foodName + ' · ' + title, url: url.href };
    });
}

export function Panel({ values, setControls, flyTo }: ControlPanelProps) {
  const detailRef = useRef<HTMLElement>(null);
  const [linksReady, setLinksReady] = useState(false);
  const [points, setPoints] = useState(new Map<string, string>());
  const [rows, setRows] = useState<Bread[]>([]);
  useEffect(() => {
    let active = true;
    void checkLinks().then(() => { if (active) setLinksReady(true); });
    loadAtlas().then(data => {
      if (!active) return;
      setPoints(new Map(data.features.flatMap(f => f.geometry ? [[f.properties.id, f.geometry.coordinates.join(',')] as const] : [])));
      setRows(data.features.map(f => f.properties)
        .sort((a, b) => displayName(a).localeCompare(displayName(b))));
    }).catch(() => {}); // Stage reports fetch failures.
    return () => { active = false; };
  }, []);
  const results = rows.filter(predicate(values));
  const regions = countsFor(rows.filter(predicate(values, 'continent')), 'continent');
  const index = results.findIndex(row => row.id === values.record);
  const current = results[index];
  const here = current && points.has(current.id) && results.filter(r => points.get(r.id) === points.get(current.id));
  function step(delta: number) {
    const start = index < 0 && delta < 0 ? 0 : index;
    setControls({ record: results[(start + delta + results.length) % results.length].id });
  }
  const photoRows = results.map(row => displayName(row) === row.foodName
    ? row : { ...row, foodName: displayName(row) });
  return <div className="bread-panel">
    <Photos detailRef={detailRef} rows={photoRows} selected={current} mapped={row => points.has(row.id)}
      visit={row => setControls({ record: row.id })} />
    <div className="bread-nav">
      <strong aria-live="polite">{values.food ? (results.length ? displayName(results[0]) : String(values.food)) : 'Bread index'} · {results.length}</strong>
      <button onClick={() => { setControls(reset); flyTo(home); }}>Clear all</button>
    </div>
    <input type="search" aria-label="Search breads" placeholder="Name, script, place or method…"
      value={String(values.query)} onChange={e => setControls({ query: e.target.value, record: '' })} />
    <Glossary query={String(values.query)} />
    <small>{results.filter(r => points.has(r.id)).length} mapped · {results.filter(r => !points.has(r.id)).length} without pins</small>
    {!!values.group && <button onClick={() => setControls({ group: '', record: '' })}>Show beyond this group ({results.length})</button>}
    {!!values.food && <button onClick={() => setControls({ food: '', record: '' })}>Remove linked food · {String(values.food)}</button>}
    <div className="bread-nav">
      <button aria-label="Previous bread" disabled={!results.length} onClick={() => step(-1)}>←</button>
      <select aria-label="Find a bread" value={current?.id ?? ''} onChange={e => setControls({ record: e.target.value })}>
        <option value="">Explore a bread…</option>
        {results.map(r => <option value={r.id} key={r.id}>{displayName(r)} · {r.bakery ?? r.city}{points.has(r.id) ? '' : ' · No pin'}</option>)}
      </select>
      <button aria-label="Next bread" disabled={!results.length} onClick={() => step(1)}>→</button>
    </div>
    {current && <article ref={detailRef} tabIndex={-1} aria-label={displayName(current)} aria-live="polite">
      <strong>{current.bakery || displayName(current)}</strong> · {current.city}
      {current.localName && current.localName !== current.foodName && !current.regional && !current.italy && !current.breadWiki && !current.north && current.id !== current.west?.id && <div dir="auto">{current.localName}</div>}
      <p>{current.note}</p>
      {current.regional?.registration && <>
        <small>{registrationLabel(current.regional.registration)}</small>
        <p>{current.regional.registration.notice}</p>
      </>}
      <RegionalNotes evidence={current.asia ?? current.west ?? current.breadWiki} id={current.id} />
      {current.regional?.parentId && <small>Parent bread · {current.regional.parentId}</small>}
      {(current.italy?.historical || current.regional?.historical) && <p>Historical bread · no current maker association</p>}
      {(current.italy?.associationOnly || current.regional?.associationOnly) && <small>Additional regional association</small>}
      {current.italy?.sense && <small>Sense · {current.italy.sense}</small>}
      <RegionalNotes evidence={current.north ?? current.italy ?? current.regional} id={current.id} />
      {current.nameNote && <section>
        <small>Usage · {current.nameNote.scope}</small>
        <p>{current.nameNote.description}</p>
        <details>
          <summary>{current.nameNote.citations.length > 1 ? 'Sources for this name' : 'Source for this name'}</summary>
          {uniqueLinks(regionalLinks(current.nameNote)).map(link => <p key={link.url}>
            <a href={link.url} target="_blank" rel="noreferrer">{link.label} ↗</a>
          </p>)}
        </details>
      </section>}
      {here && here.length > 1 && here.length < results.length &&
        <button onClick={() => setControls({ group: here.map(r => r.id).join(',') })}>
          Browse this pin · {here.length}
        </button>}
      <small>{current.entry} · {current.category} · {points.has(current.id) ? current.displayPrecision ?? current.precision : 'No map point'}</small>
      {current.uncertainty && <p>{current.uncertainty}</p>}
      {current.supportUrl && <a href={current.supportUrl} target="_blank" rel="noreferrer">{current.supportTitle} ↗</a>}
      {current.flatBreadReference && <a href={current.flatBreadReference} target="_blank" rel="noreferrer">Additional evidence ↗</a>}
      {current.nameSource && <a href={current.nameSource} target="_blank" rel="noreferrer">Names and spellings ↗</a>}
      {current.hydration && <p>Example recipe · {current.waterG} g water / {current.flourG} g flour = {current.hydration}%</p>}
      <a href={current.sourceUrl} target="_blank" rel="noreferrer">{current.sourceTitle ?? 'Wikipedia · bread & technique'} ↗</a>
      {linksReady && related(current).map(link => <a key={link.url} href={link.url}>{link.label} →</a>)}
    </article>}
    {!results.length && <small>No bread records match. Clear a filter or try another spelling.</small>}
    <div className="bread-regions">
      {[...regions].sort(([a], [b]) => a.localeCompare(b)).map(([region, items]) =>
        <button key={region} aria-pressed={values.continent === region}
          onClick={() => setControls({ continent: values.continent === region ? '' : region, record: '' })}>
          {region} · {items}
        </button>)}
    </div>
    <div className="bread-grid">
      {keys.map(k => {
        const options = [...new Set(rows.map(r => value(r, k)))].sort();
        const available = rows.filter(predicate(values, k));
        const counts = countsFor(available, k);
        return <label key={k}>{facets[k]}
          <select value={String(values[k])} onChange={e => setControls({ [k]: e.target.value, record: '' })}>
            <option value="">All ({available.length})</option>
            {options.map(opt => {
              const count = counts.get(opt) ?? 0;
              return <option key={opt} value={opt} disabled={!count}>{opt} ({count})</option>;
            })}
          </select>
        </label>;
      })}
    </div>
    <AtlasDownloads atlas="bread" />
    <small>¹ Water by flour weight in one recipe. Unknown means this atlas lacks evidence. Filters describe examples, not regional rules.</small>
  </div>;
}

export const home = { center: [32, 28] as [number, number], zoom: 1.6 };
