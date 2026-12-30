import { Photos } from '../../lib/food-photos/Photos';
import { RegionalNotes, AtlasDownloads } from '../../lib/AtlasSources';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { dataUrl, fetchCachedJson, type ControlPanelProps } from '../../lib/view-types';
import { isComparison, camera, familyName, groupSites, orderedResults, site, link, focusId, load, matches, palette, practiceLinks, relatedFoods, reset, slug, type Entry, type Tradition } from './atlas';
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

  const peers = new Map((entry.process === 'Unspecified' ? [] : entries).map(e => e.properties)
    .filter(p => p.foodId !== entry.foodId && p.process === entry.process)
    .sort((a, b) => Number(b.substrate === entry.substrate) - Number(a.substrate === entry.substrate))
    .map(p => [p.foodId, p.foodName]));
  return <div className="fa-related">
    {targets.map(({ view, foodId, foodName }) => <a key={view + foodId} href={link(view, foodId)}>{foodName} in {view === 'bread-atlas' ? 'Bread Atlas' : 'Microbial World of Food'} ↗</a>)}
    {entry.process !== 'Unspecified' && <span>Also in {entry.process.toLowerCase()}</span>}
    {entry.process !== 'Unspecified' && [...peers].slice(0, 2).map(([id, name]) => <a key={id} href={link(slug, id)}>{name} ↗</a>)}
  </div>;
}

function recordPlace(row: Tradition) {
  const account = row.latin ?? row.oceania;
  return account?.historical ? row.place + ' · ' + account.scope : row.place;
}

export const Panel = memo(function Panel({ values, setControls, flyTo }: ControlPanelProps) {
  const detailRef = useRef<HTMLElement>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  useEffect(() => {
    let active = true;
    load().then(data => { if (active) setEntries(data.features); }).catch(() => {}); // stage reports failures
    return () => { active = false; };
  }, []);
  const results = useMemo(() => matches(entries, values), [entries, values]);
  const sites = groupSites(matches(entries, { ...values, site: '' }));
  const ordered = useMemo(() => orderedResults(results, String(values.query)), [results, values.query]);
  const cards = ordered.map(({ properties: row }) => {
    if (row.sea || row.central || row.maghreb) return { ...row, foodName: row.localName };
    const place = recordPlace(row);
    return place === row.place ? row : { ...row, place };
  });
  const familyTitle = values.food === 'sfenj' ? 'Sfenj family' : values.food === 'mauby-bark' ? 'Mabí / Maví'
    : familyName(entries, String(values.food));
  const regions = new Map<string, number>();
  for (const {properties: item} of matches(entries, {...values, continent: '', site: ''})) {
    regions.set(item.continent, (regions.get(item.continent) ?? 0) + 1);
  }
  if (values.continent && !regions.has(String(values.continent))) regions.set(String(values.continent), 0);
  const enrichments = results.filter(e => e.properties.nondairy?.action === 'enrich').length;
  const designations = results.filter(e => e.properties.designation).length;
  const products = results.filter(e => e.properties.kind === 'product' && !e.properties.designation).length;
  const foods = new Set(results.filter(e => ['tradition','family','variety'].includes(e.properties.kind))
    .map(e => e.properties.foodId));
  const selected = results.find(e => e.id === values.selection);
  const p = selected?.properties;
  const detail = p?.nondairy;
  const regional = p?.westAfrica ?? p?.central ?? p?.maghreb;
  const parent = p?.latin?.historical && p.latin.parentId
    ? entries.find(e => e.id === p.latin?.referenceId && e.properties.foodId === p.latin?.parentId)
    : regional?.parentId
      ? entries.find(e => e.id === regional.referenceId && e.properties.foodId === regional.parentId)
      : undefined;
  const reference = parent ?? (detail?.referenceId && entries.find(e => e.id === detail.referenceId));
  const nearby = selected ? sites.get(site(selected)) ?? [] : [];
  function visit(entry: Entry) {
    setControls({ selection: entry.properties.recordId });
    const destination = camera(entry);
    if (destination) flyTo(destination);
  }
  function step(direction: number) {
    const i = selected ? ordered.indexOf(selected) : direction > 0 ? -1 : 0;
    visit(ordered[(i + direction + results.length) % results.length]);
  }
  const filters = [
    ['category', 'Category', 'All categories'],
    ['kind', 'Record type', 'All types'],
    ['precision', 'Precision', 'All scales'],
    ['process', 'Process', 'All processes'],
    ['timeGroup', 'Time unit', 'Any duration'],
  ] as const;

  return <div className="fa-panel">
    <Photos detailRef={detailRef} rows={cards} selected={p}
      mapped={row => !!ordered.find(e => e.id === row.recordId)?.geometry}
      visit={row => visit(ordered.find(e => e.id === row.recordId)!)} />
    <div className="fa-line">
      <strong aria-live="polite">{values.food ? familyTitle : 'Records'} · {results.length}</strong>
      <button onClick={() => { setControls(reset); flyTo({ center: [31, 24], zoom: 1.96 }); }}>Clear all</button>
    </div>
    <small>{foods.size} foods {products > 0 && <>· {products} products </>}
      {designations > 0 && <>· {designations} designations </>}
      {enrichments > 0 && <>· {enrichments} supporting records </>}· {values.site ? Number(!!results.length) : sites.size} points · {results.filter(e => !e.geometry).length} without pins</small>
    {entries.some(e => e.properties.designation) && <select aria-label="Inventory scope" value={String(values.scope)}
      onChange={e => setControls({ ...reset, scope: e.target.value })}>
      <option value="">All records</option>
      <option value="foods">Exclude designations</option>
      <option value="associations">Associations only</option>
      <option value="enrichments">Supporting records only</option>
      <option value="designations">Only designations</option>
    </select>}
    {p && <article ref={detailRef} tabIndex={-1} aria-label={p.recordId === 'is-do-mabi' ? p.foodName + ' · ' + p.place : p.foodName} style={{ borderColor: palette[p.substrate] }}>
      <div className="fa-line"><b>{p.foodName}</b><span>{p.place}</span></div>
      {p.localName && p.localName !== p.foodName && <div dir="auto" lang={p.language}>{p.localName}</div>}
      {p.recordId !== p.west?.id && p.recordId !== p.asia?.id && !p.latin?.scopedAliases && p.aliases && p.aliases.some(a => a !== p.localName) && <small>Search aliases · {p.aliases.filter(a => a !== p.localName).join(' · ')}</small>}
      <small>{p.kind} · {p.category} · {selected?.geometry ? (p.displayPrecision ?? p.precision) + ' reference' : 'No map point'}<br/>{p.ingredients} · {p.process}</small>
      {detail && <small>{detail.action === 'enrich' ? 'Supporting evidence' : 'Association'}
        {selected?.geometry && ' · Settlement only, no origin or venue implied'}</small>}
      <p>{p.context}</p>
      {p.westAfrica && <p>{p.westAfrica.uncertainty}</p>}
      {p.maghreb?.uncertainty && <p>{p.maghreb.uncertainty}</p>}
      {detail?.terms.map(t => <small key={t.term}>
        {t.scope === 'article' ? 'Review-wide term' : 'Term in this account'} · <span lang={t.language}>{t.term}</span>
      </small>)}
      {detail?.unmapped && <small>{detail.unmapped}</small>}
      {practiceLinks(detail).map(l => <a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.label} ↗</a>)}
      {reference && <button onClick={() => {
        setControls({ ...reset, selection: reference.properties.recordId });
        const destination = camera(reference);
        if (destination) flyTo(destination);
      }}>{parent || detail?.action === 'named form' ? 'Parent food' : detail?.action === 'enrich' ? 'Wider record' : 'Related record'} · {parent?.properties.foodName ?? reference.properties.place}</button>}
      <RegionalNotes evidence={p.asia ?? p.west ?? p.westAfrica ?? detail ?? p.africa ?? p.latin ?? p.oceania ?? p.sea ?? p.central ?? p.maghreb} id={p.recordId} />
      {[...(p.seaNotes ?? []), ...(p.centralNotes ?? []), ...(p.maghrebNotes ?? [])].map(note => <section key={note.id}>
        <div><small>{isComparison(note) ? 'Comparison only' : note.action === 'native' ? 'Local spelling' : note.action === 'alias' ? 'Alternate name' : 'Attached observation'} · {note.citations[0].license} · No map point</small></div>
        <RegionalNotes evidence={note} id={p.recordId} />
      </section>)}
      {p.latinNotes?.map(note => <section key={note.id}>
        <div><small>Attached observation · {note.citations[0].license} · No map point</small></div>
        <RegionalNotes evidence={note} id={p.recordId} />
      </section>)}
      {p.westAfricaNotes?.map(note => <section key={note.id}>
        <small>{note.action === 'alias' ? 'Alternate name' : 'Attached observation'} · {note.language === 'und' ? 'Language unspecified' : note.language} · {note.citations[0].license} · No map point</small>
        <RegionalNotes evidence={note} id={p.recordId} />
      </section>)}
      {p.africaNotes?.map(note => <section key={note.id}>
        <div><small>Attached observation · {note.basis} · No map point</small></div>
        <RegionalNotes evidence={note} id={p.recordId} />
      </section>)}
      <strong>{p.duration ?? 'Duration unknown'}</strong>
      {p.producer && <p>Documented maker · {p.producer}</p>}
      {nearby.length > 1 && <label className="fa-neighbours">At this point · {nearby.length}
        <select aria-label="At this point" value={p.recordId} onChange={e => visit(nearby.find(r => r.id === e.target.value)!)}>
          {nearby.map(e => <option key={e.id} value={e.id}>{e.properties.foodName}</option>)}
        </select>
      </label>}
      <Related key={p.recordId} entry={p} entries={entries} />
      {!values.food && <a href={link(slug, focusId(p))}>Focus this food</a>}
      <button onClick={e => {
        const box = e.currentTarget.closest('aside')?.querySelector('.feature-box');
        box?.querySelector('a')?.focus({ preventScroll: true });
        box?.scrollIntoView();
      }}>Sources ↓</button>
    </article>}
    <div className="fa-chips fa-regions" aria-label="World regions" role="group">
      {[...regions].sort().map(([region, count]) =>
        <button key={region} aria-pressed={values.continent === region} onClick={() => {
          const continent = values.continent === region ? '' : region;
          const next = { ...values, continent, site: '', selection: '' };
          setControls(next);
          const first = matches(entries, next).find(e => e.geometry);
          if (first && continent) flyTo({center: camera(first)!.center, zoom: 2.35});
        }}>{region} <b>{count}</b></button>)}
    </div>
    <input type="search" aria-label="Search foods, producers and places" placeholder="Food, local name, maker or place…" value={String(values.query)}
      onChange={e => setControls({ food: '', site: '', query: e.target.value, selection: '' })} />
    <select aria-label="Browse map points" value={String(values.site)} onChange={e => {
      const key = e.target.value;
      const first = sites.get(key)?.[0];
      setControls({ site: key, selection: first?.properties.recordId ?? '' });
      if (first) flyTo(camera(first)!);
    }}>
      <option value="">All matching points ({sites.size})</option>
      {[...sites].sort((a,b) => a[1][0].properties.place.localeCompare(b[1][0].properties.place))
        .map(([key,group]) => <option key={key} value={key}>{[...new Set(group.map(e => e.properties.place))].join(' / ')} · {group.length}</option>)}
    </select>
    {!results.length && <strong role="status">No matches. Clear all to start again.</strong>}
    <div className="fa-nav">
      <button aria-label="Previous record" disabled={!results.length} onClick={() => step(-1)}>←</button>
      <select aria-label="Visit a record" value={p?.recordId ?? ''} onChange={e => {
        const item = results.find(r => r.id === e.target.value);
        if (item) visit(item);
      }}>
        <option value="" disabled>{results.length ? 'Visit a record…' : 'No matches'}</option>
        {ordered.map(({ properties: r, geometry }) =>
          <option key={r.recordId} value={r.recordId}>{r.sea || r.central || r.maghreb ? r.localName : r.foodName} · {recordPlace(r)}{geometry ? '' : ' · No pin'}</option>)}
      </select>
      <button aria-label="Next record" disabled={!results.length} onClick={() => step(1)}>→</button>
    </div>
    <div className="fa-chips" role="group" aria-label="Main substrate">
      {Object.entries(palette).map(([name, color]) =>
        <button key={name} aria-pressed={values.substrate === name}
          onClick={() => setControls({ food: '', site: '', substrate: values.substrate === name ? '' : name, selection: '' })}>
          <i style={{ background: color }} />{name}
        </button>)}
    </div>
    <div className="fa-filters">{filters.map(([key, title, all]) => <label key={key}>{title}
      <select value={String(values[key])} onChange={e => setControls({ food: '', site: '', [key]: e.target.value, selection: '' })}>
        <option value="">{all}</option>
        {[...new Set(entries.map(e => e.properties[key]))].sort().map(v => <option key={v}>{v}</option>)}
      </select>
    </label>)}</div>
    <a download href={dataUrl(slug + '.geojson')}>Download all records and credits (GeoJSON)</a>
    <small>Keep maghrebCredits with the GeoJSON to resolve Maghreb citations. Source links are in sourceUrl.</small>
    <AtlasDownloads atlas="fermentation" />
    <small>Time follows the cited stage and unit. Unknown means no clear time was recorded here. Pale rims zoom in. Use Visit a record for all records, including those without pins.</small>
  </div>;
}, (before, after) => before.values === after.values);
