import { expandCredits } from '../lib/fermentation-credits.ts';

// This list is deliberately independent of view discovery, cached data and location.
export const origin = 'https://web.rustgis.app';
const dataRoot = 'https://jahnzh.github.io/map/data/';
const notes = 'https://jahnzh.github.io/map/studio-credits.html';
const credits = 'https://github.com/jahnzh/map/blob/main/pipelines/';

export const layers = [
  { id: 'bread-atlas', name: 'Bread Atlas', color: '#c94d12',
    credit: 'Wikimedia contributors, MAFF & others · individual licences', source: credits + 'bread-atlas/README.md',
    precision: 'Country, region or town · bakeries at city level' },
  { id: 'fermentation-atlas', name: 'Fermentation Atlas', color: '#006fa8',
    credit: 'Wikimedia contributors, FermDB, MAFF & others · individual licences', source: credits + 'fermentation-atlas/README.md',
    precision: 'Country, region or locality references' },
  { id: 'microbial-world-of-food', name: 'The Microbial World of Food', color: '#982394',
    credit: 'Food science authors · CC BY 4.0', source: credits + 'microbial-world-of-food/studies.csv',
    precision: 'Country labels only' },
  { id: 'a-thousand-lighthouses', name: 'A Thousand Lighthouses', color: '#007d53',
    credit: '© OpenStreetMap contributors · ODbL', source: 'https://www.openstreetmap.org/copyright',
    precision: 'Mapped stations · unsuitable for navigation' },
  { id: 'ancient-world', name: 'Ancient World', color: '#8b4f2e',
    credit: 'Pleiades gazetteer · CC BY 3.0 US', source: notes + '#pleiades',
    precision: 'Representative ancient place coordinates' },
  { id: 'world-languages', file: 'languages', name: 'World Languages', color: '#5844bb',
    credit: 'Hammarström et al. (2026) · Glottolog 5.4 CLDF · CC BY 4.0', source: notes + '#glottolog',
    precision: 'Language reference points · approximate' },
];

type Layer = typeof layers[number];

export function selected(ids: string[]) {
  if (!Array.isArray(ids)) throw Error('Choose public layers.');
  const choices = layers.filter(layer => ids.includes(layer.id));
  if (!choices.length || choices.length !== ids.length) throw Error('Choose public layers.');
  return choices;
}

function address(layer: Layer) {
  return dataRoot + (layer.file ?? layer.id) + '.geojson';
}

export function isReady(event: MessageEvent, frame: Window | null) {
  const data = event.data;
  return !!frame && event.source === frame && event.origin === origin &&
    data !== null && typeof data === 'object' && !Array.isArray(data) &&
    Object.keys(data).length === 1 && Object.hasOwn(data, 'rustgis') && data.rustgis === 'ready';
}

type Row = Record<string, unknown>;

function point(geometry: GeoJSON.Geometry | null) {
  if (geometry === null) return null;
  if (geometry.type === 'Point' && Array.isArray(geometry.coordinates)) {
    const [x, y] = geometry.coordinates;
    if (Number.isFinite(x) && Math.abs(x) <= 180 && Number.isFinite(y) && Math.abs(y) <= 90)
      return { Point: { x, y } };
  }
  throw Error('Invalid atlas point');
}

// RustGIS format 2. Keep unlocated rows in the attribute table and structured evidence as JSON.
function projectLayer(layer: Layer, data: GeoJSON.FeatureCollection<GeoJSON.Geometry | null, Row>, id: number) {
  if (data.type !== 'FeatureCollection' || !Array.isArray(data.features) || !data.features.length)
    throw Error('Missing features');
  const rows = data.features.map(f => {
    if (f.type !== 'Feature' || !f.properties || typeof f.properties !== 'object' || Array.isArray(f.properties))
      throw Error('Invalid feature');
    return f.properties;
  });
  const metadata = data as typeof data & { snapshot?: string; license?: string };
  const provenance = [layer.credit, layer.source, metadata.snapshot, metadata.license].filter(Boolean).join(' · ');
  const names = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const fields = names.map(name => {
    const values = rows.filter(r => Object.hasOwn(r, name) && r[name] != null);
    return { name, ty: values.every(r => typeof r[name] === 'number') ? 'Double' : 'Text' };
  });
  const features = data.features.map((f, index) => ({
    id: index + 1, geometry: point(f.geometry),
    attrs: fields.map(({ name, ty }) => {
      const v = Object.hasOwn(f.properties, name) ? f.properties[name] : null;
      if (v == null) return 'Null';
      return ty === 'Double' ? { Float: v } : { Text: typeof v === 'string' ? v : JSON.stringify(v) };
    }),
  }));
  const fill = [1, 3, 5].map(i => parseInt(layer.color.slice(i, i + 2), 16));
  return {
    id, name: layer.name, visible: true, credit: provenance,
    dataset: { name: layer.name, geometry_type: 'Point', fields, features },
    renderer: { Single: { fill: [...fill, 225], stroke: [255, 255, 255, 230],
      stroke_width: 0.7, size: 7, marker: 'Circle' } },
    labels: { enabled: false, field: '', size: 10, color: [0, 0, 0, 255], halo: true, bold: false, placement: 'Auto' },
    transparency: 0, selection: [], expanded: true, selectable: true, graphics: false,
  };
}

export async function project(ids: string[], signal: AbortSignal, width: number) {
  const choices = selected(ids);
  const content = await Promise.all(choices.map(async (layer, i) => {
    const res = await fetch(address(layer), { signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw Error('Public snapshot unavailable');
    const data = await res.json();
    if (layer.id === 'fermentation-atlas') {
      if (data.parts?.length) throw Error('Studio needs the complete Fermentation collection');
      // The project carries attributes, not GeoJSON collection metadata.
      return projectLayer(layer, { ...data, features: expandCredits(data, data.features) }, i + 1);
    }
    return projectLayer(layer, data, i + 1);
  }));
  // Long URLs on RustGIS's canvas can cover a phone map. Store the full
  // credits in a native project table there and keep the linked host credits.
  const compact = width < 640;
  const tables = compact ? [{
    id: 1, name: 'Layer credits', geometry_type: 'None',
    fields: ['Layer', 'Attribution', 'Source'].map(name => ({ name, ty: 'Text' })),
    features: content.map(({ id, name, credit }, index) => ({
      id, geometry: null, attrs: [name, credit, choices[index].source].map(Text => ({ Text })),
    })),
  }] : [];
  if (compact) content.forEach((layer, i) => { layer.credit = choices[i].credit; });
  return JSON.stringify({
    tables, next_table_id: tables.length + 1,
    format: 2, requires: ['layer-credit'], name: 'Public atlas', active_map: 0,
    maps: [{ name: 'World', layers: content, next_layer_id: content.length + 1,
      basemap: 'Paper', projection: 'WebMercator', graticule: true,
      camera: { center: { x: 0, y: 3200000 }, res: 41000000 / (compact ? Math.max(240, width - 48) : width - 320) } }],
  });
}
