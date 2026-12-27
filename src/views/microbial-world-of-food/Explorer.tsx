import { useEffect, useState } from 'react';
import type { ControlPanelProps } from '../../lib/view-types';
import { center, colors, count, defaults, overview, load, matches, related, roles, type Entry } from './atlas';
import './view.css';

export function Explorer({ values, setControls, flyTo }: ControlPanelProps) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    load().then(data => { if (active) setEntries(data.features); },
      () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  if (!entries.length) return <p role="status">{failed ? 'Evidence unavailable' : 'Loading evidence…'}</p>;

  const foods = new Map(entries.map(({properties: p}) => [p.foodId, p.foodName]));
  const taxa = new Map(entries.flatMap(({properties: p}) => p.organisms.map(t => [t.name, t.group] as const)));
  const results = matches(entries, values);
  const index = Math.max(0, results.findIndex(f => f.properties.id === values.record));
  const current = results[index];
  if (!current) return <button onClick={() => setControls(defaults)}>Show all records</button>;
  const p = current.properties;
  const links = related(p.foodId);

  function focus(entry: Entry, filters = values) {
    setControls({ ...filters, record: entry.properties.id });
    flyTo({ center: center(entry), zoom: 3 });
  }
  function reset() {
    setControls(defaults);
    flyTo(overview);
  }
  // Each lens starts a fresh comparison, so every option has results.
  function filter(key: 'food' | 'organism', value: string) {
    const next = { ...defaults, [key]: value };
    if (!value) return reset();
    focus(matches(entries, next)[0], next);
  }

  return <div className="microbes">
    <div className="micro-row">
      <strong>Explore by microbe or food</strong>
      <button onClick={reset}>Clear</button>
    </div>
    <select aria-label="Microorganism" value={String(values.organism)}
      onChange={e => filter('organism', e.target.value)}>
      <option value="">All microorganisms ({taxa.size})</option>
      {['Bacterium', 'Yeast', 'Mold'].map(group => <optgroup key={group} label={group}>
        {[...taxa].filter(([,g]) => g === group).sort().map(([name]) =>
          <option key={name} value={name}>{name} · {matches(entries, {organism: name}).length}</option>)}
      </optgroup>)}
    </select>
    <select aria-label="Food" value={String(values.food)} onChange={e => filter('food', e.target.value)}>
      <option value="">All foods ({foods.size})</option>
      {[...foods].sort().map(([id,name]) => <option key={id} value={id}>{name}</option>)}
    </select>
    <div className="micro-row">
      <strong aria-live="polite">Evidence {index + 1} / {results.length}</strong>
      {results.length > 1 && <>
        <button aria-label="Previous record" onClick={() => focus(results.at(index - 1)!)}>←</button>
        <button aria-label="Next record" onClick={() => focus(results[(index + 1) % results.length])}>→</button>
      </>}
    </div>
    <select aria-label="Evidence record" value={index} onChange={e => focus(results[+e.target.value])}>
      {results.map(({properties: r}, i) =>
        <option key={r.id} value={i}>{r.foodName} · {r.country} · {r.geography}</option>)}
    </select>
    <article>
      <div className="micro-row">
        <h3>{p.foodName}</h3>
        <button onClick={() => focus(current)}>Locate</button>
      </div>
      <b><i style={{background: colors[p.kind]}}/>{roles[p.kind]}</b>
      <p>{p.country} · {p.geography}</p>
      <p>{p.finding}</p>
      {p.organisms.map(t => <div key={t.name}>
        <button className="micro-taxon" aria-pressed={values.organism === t.name}
          onClick={() => values.organism === t.name ? reset() : focus(current, { ...defaults, organism: t.name })}>
          <em>{t.name}</em>
          <small>{t.group} · {t.name.includes('subsp.') ? 'subspecies' : t.name.includes(' ') ? 'species' : 'genus only'} · {count(matches(entries, {organism: t.name}).length, 'record')}</small>
        </button>
        {t.alias && <small>Also <a target="_blank" rel="noreferrer" href={t.aliasUrl}
          title={t.aliasAuthor + ' (PDF)'}>{t.alias}</a></small>}
      </div>)}
      <a href={p.sourceUrl} target="_blank" rel="noreferrer">{p.citation} ↗</a>
      <small>PDF · {p.locator} · Checked {p.verified}</small>
      {links.length > 0 && <div className="micro-row">{links.map(l =>
        <a key={l.url} href={l.url}>{l.label} →</a>)}</div>}
    </article>
    <p>Country labels show the stated context. Detection alone cannot establish function, viability or use as a starter. Each record covers only the material or practice described.</p>
    <p>Summaries adapted under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> ·
      <a href="https://www.naturalearthdata.com/about/terms-of-use/"> Natural Earth labels</a></p>
  </div>;
}
