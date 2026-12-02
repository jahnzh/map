import type { Feature, FeatureCollection } from 'geojson';
import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  MapMouseEvent,
  PointLike,
} from 'maplibre-gl';
import {
  dataUrl,
  defineView,
  fetchCachedJson,
  greatCircleArcSegments,
  type ControlValues,
  type SelectedFeature,
} from '../../lib/view-types';

// ── Data files written by pipelines/build_coffee_trade_flows.py ──────────────

type FlowRecord = [year: number, origin: number, importer: number, tonnes: number, flag?: string];

interface SourceMeta {
  citations: { trade: string; production: string };
  urls: { trade: string; production: string };
  flags: Record<string, string>;
  years: [number, number];
}

interface YearStats {
  reporters: number;
  pairs: number;
  tonnes: number;
  kept: number;
  keptTonnes: number;
}

interface FlowsFile {
  meta: SourceMeta & { floorTonnes: number };
  years: Record<string, YearStats>;
  flows: FlowRecord[];
}

interface Country {
  m49: number;
  name: string; // FAOSTAT area name
  label: string; // Natural Earth short name, or the FAOSTAT name for a historical area
  lon: number;
  lat: number;
  region: string;
  subregion: string;
  imp?: (number | null)[];
  out?: number[];
  prod?: (number | null)[];
  prodFlag?: string;
  grows?: string;
  plottedAt?: string;
  prodSuspect?: { from: number; to: number; reason: string };
}

interface CountriesFile {
  meta: SourceMeta;
  countries: Country[];
}

// ── Layers ───────────────────────────────────────────────────────────────────

const ARC_SRC = 'coffee-trade-flows-arcs-src';
const NODE_SRC = 'coffee-trade-flows-nodes-src';
const ARC_LAYER = 'coffee-trade-flows-arcs';
const PROD_LAYER = 'coffee-trade-flows-production';
const PROD_UNSCALED_LAYER = 'coffee-trade-flows-production-unscaled';
const IMPORT_CASING_LAYER = 'coffee-trade-flows-imports-casing';
const IMPORT_LAYER = 'coffee-trade-flows-imports';
const NODE_LAYER = 'coffee-trade-flows-nodes';
const LABEL_LAYER = 'coffee-trade-flows-labels';
const ALL_LAYERS = [
  LABEL_LAYER,
  NODE_LAYER,
  IMPORT_LAYER,
  IMPORT_CASING_LAYER,
  PROD_UNSCALED_LAYER,
  PROD_LAYER,
  ARC_LAYER,
];

// ── Colours (shared by the legend and the paint expressions) ─────────────────

const COLOR = {
  southAmerica: '#34d399',
  northAmerica: '#facc15',
  africa: '#fb923c',
  asiaPacific: '#38bdf8',
  reexport: '#e879f9',
  ring: '#f8fafc',
  ringCasing: '#0f172a',
  unscaled: '#94a3b8',
};

function originColor(c: Country, grows: boolean): string {
  if (!grows) return COLOR.reexport;
  if (c.subregion === 'South America') return COLOR.southAmerica;
  if (c.region === 'Americas') return COLOR.northAmerica;
  if (c.region === 'Africa') return COLOR.africa;
  return COLOR.asiaPacific;
}

// ── Controls ─────────────────────────────────────────────────────────────────

const FIRST_YEAR = 1986;
const LAST_YEAR = 2024;
const DEFAULT_YEAR = 2023;
// The minimum-flow slider steps through these tonnages; the data file's own floor is the first.
const FLOOR_STEPS = [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
/** The slider position that stands for a tonnage, as a bookmark has to give it. */
const floorStep = (tonnes: number) => FLOOR_STEPS.indexOf(tonnes);
const DEFAULT_FLOOR_STEP = floorStep(1000);

type FlowType = 'all' | 'producers' | 'reexports';

interface ViewState {
  year: number;
  minTonnes: number;
  flowType: FlowType;
  showProduction: boolean;
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const fmtMt = (n: number) => `${(n / 1e6).toFixed(2)} Mt`;
const fmtPct = (part: number, whole: number) => `${((part / whole) * 100).toFixed(1)} %`;

function readState(controls: ControlValues, meta: SourceMeta): ViewState {
  const year = Math.round(Number(controls.year ?? DEFAULT_YEAR));
  const step = Math.round(Number(controls.minTonnes ?? DEFAULT_FLOOR_STEP));
  const flowType = String(controls.flowType ?? 'all');
  return {
    year: Math.max(meta.years[0], Math.min(meta.years[1], year)),
    minTonnes: FLOOR_STEPS[Math.max(0, Math.min(FLOOR_STEPS.length - 1, step))],
    flowType: flowType === 'producers' || flowType === 'reexports' ? flowType : 'all',
    showProduction: Boolean(controls.showProduction ?? true),
  };
}

// ── Model: the two files indexed for per-year lookups ────────────────────────

interface Model {
  flows: FlowsFile;
  meta: SourceMeta;
  countries: Map<number, Country>;
  byYear: Map<number, FlowRecord[]>; // each year's flows, largest first
  firstYear: number;
}

const models = new WeakMap<FlowsFile, Model>();

function getModel(flows: FlowsFile, countries: CountriesFile): Model {
  let model = models.get(flows);
  if (!model) {
    const byYear = new Map<number, FlowRecord[]>();
    for (const rec of flows.flows) {
      const list = byYear.get(rec[0]);
      if (list) list.push(rec);
      else byYear.set(rec[0], [rec]);
    }
    model = {
      flows,
      meta: countries.meta,
      countries: new Map(countries.countries.map((c) => [c.m49, c])),
      byYear,
      firstYear: countries.meta.years[0],
    };
    models.set(flows, model);
  }
  return model;
}

const growsIn = (m: Model, c: Country, year: number) => c.grows?.[year - m.firstYear] === '1';
const importsIn = (m: Model, c: Country, year: number) => c.imp?.[year - m.firstYear] ?? null;
const outflowIn = (m: Model, c: Country, year: number) => c.out?.[year - m.firstYear] ?? 0;
const productionIn = (m: Model, c: Country, year: number) => c.prod?.[year - m.firstYear] ?? null;
const productionFlagIn = (m: Model, c: Country, year: number) => c.prodFlag?.[year - m.firstYear] ?? '-';
const suspectIn = (c: Country, year: number) =>
  !!c.prodSuspect && year >= c.prodSuspect.from && year <= c.prodSuspect.to;

function matchesType(m: Model, rec: FlowRecord, flowType: FlowType): boolean {
  if (flowType === 'all') return true;
  const origin = m.countries.get(rec[1]);
  const grows = !!origin && growsIn(m, origin, rec[0]);
  return flowType === 'producers' ? grows : !grows;
}

// ── GeoJSON builders ─────────────────────────────────────────────────────────

const DEG = Math.PI / 180;

function arcSteps(from: Country, to: Country): number {
  const cos =
    Math.sin(from.lat * DEG) * Math.sin(to.lat * DEG) +
    Math.cos(from.lat * DEG) * Math.cos(to.lat * DEG) * Math.cos((to.lon - from.lon) * DEG);
  const degrees = Math.acos(Math.max(-1, Math.min(1, cos))) / DEG;
  return Math.max(6, Math.min(64, Math.ceil(degrees / 2.5)));
}

// Width grows with the square root of tonnes, so the largest flow (about 490,000 t) is roughly
// eight times as wide as a 1,000 t one instead of 490 times: the fans stay readable over Europe.
const arcWidth = (tonnes: number) => 0.55 + 6.5 * Math.sqrt(Math.min(tonnes, 600_000) / 500_000);
const arcOpacity = (tonnes: number) =>
  Math.max(0.28, Math.min(0.92, 0.28 + 0.17 * (Math.log10(tonnes) - 2)));

function buildArcs(m: Model, year: number): FeatureCollection {
  const features: Feature[] = [];
  for (const rec of m.byYear.get(year) ?? []) {
    const [, originId, importerId, tonnes, flag] = rec;
    const origin = m.countries.get(originId);
    const importer = m.countries.get(importerId);
    if (!origin || !importer) continue;
    if (origin.lon === importer.lon && origin.lat === importer.lat) continue;
    const grows = growsIn(m, origin, year);
    features.push({
      type: 'Feature',
      geometry: {
        type: 'MultiLineString',
        coordinates: greatCircleArcSegments(
          [origin.lon, origin.lat],
          [importer.lon, importer.lat],
          arcSteps(origin, importer)
        ),
      },
      properties: {
        o: originId,
        i: importerId,
        t: tonnes,
        flag: flag ?? 'A',
        cls: grows ? 'p' : 'r',
        color: originColor(origin, grows),
        w: arcWidth(tonnes),
        op: arcOpacity(tonnes),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function buildNodes(m: Model, year: number): FeatureCollection {
  const endpoints = new Set<number>();
  for (const rec of m.byYear.get(year) ?? []) {
    endpoints.add(rec[1]);
    endpoints.add(rec[2]);
  }
  const rows: { c: Country; imp: number; prod: number; unscaled: boolean; weight: number }[] = [];
  for (const c of m.countries.values()) {
    const imp = importsIn(m, c, year) ?? 0;
    const prodRaw = productionIn(m, c, year) ?? 0;
    const unscaled = prodRaw > 0 && suspectIn(c, year);
    const prod = unscaled ? 0 : prodRaw;
    if (!(imp > 0 || prodRaw > 0 || endpoints.has(c.m49))) continue;
    rows.push({ c, imp, prod, unscaled, weight: Math.max(imp, prod, outflowIn(m, c, year)) });
  }
  const rank = new Map([...rows].sort((a, b) => b.weight - a.weight).map((r, index) => [r.c.m49, index + 1]));
  return {
    type: 'FeatureCollection',
    features: rows.map(({ c, imp, prod, unscaled, weight }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: {
        m49: c.m49,
        label: c.label,
        imp,
        prod,
        unscaled: unscaled ? 1 : 0,
        weight,
        rank: rank.get(c.m49) ?? rows.length,
        color: originColor(c, growsIn(m, c, year)),
      },
    })),
  };
}

// ── Paint helpers ────────────────────────────────────────────────────────────

/** Bubble radius in pixels: area proportional to tonnes, growing gently with zoom. */
function bubbleRadius(prop: 'imp' | 'prod'): ExpressionSpecification {
  const at = (k: number): ExpressionSpecification => ['max', 1.6, ['*', k, ['sqrt', ['get', prop]]]];
  return ['interpolate', ['linear'], ['zoom'], 1, at(0.0115), 4, at(0.028), 7, at(0.05)];
}

const ARC_WIDTH: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  1,
  ['*', 0.7, ['get', 'w']],
  3,
  ['get', 'w'],
  6,
  ['*', 1.6, ['get', 'w']],
];

function arcFilter(s: ViewState): FilterSpecification {
  const clauses: unknown[] = ['all', ['>=', ['get', 't'], s.minTonnes]];
  if (s.flowType === 'producers') clauses.push(['==', ['get', 'cls'], 'p']);
  if (s.flowType === 'reexports') clauses.push(['==', ['get', 'cls'], 'r']);
  return clauses as FilterSpecification;
}

/**
 * The basemap's own upright label font, so the glyph server is sure to have it.
 * Null when the style has no glyphs (raster basemaps) or no label layers (Dark, No Labels).
 */
function basemapFont(map: MapLibreMap): string[] | null {
  const style = map.getStyle();
  if (!style?.glyphs) return null;
  let fallback: string[] | null = null;
  for (const layer of style.layers ?? []) {
    if (layer.type !== 'symbol') continue;
    const font: unknown = layer.layout?.['text-font'];
    if (!Array.isArray(font) || font.length === 0 || !font.every((f) => typeof f === 'string')) continue;
    const stack = font as string[];
    if (!/italic/i.test(stack[0])) return stack;
    fallback ??= stack;
  }
  return fallback;
}

// ── Inspector ────────────────────────────────────────────────────────────────

type Selection = { kind: 'country'; m49: number } | { kind: 'flow'; origin: number; importer: number };

function flagText(meta: SourceMeta, flag: string): string {
  const text = meta.flags[flag];
  return text ? `${flag} · ${text}` : flag;
}

function coverageText(m: Model, year: number): string {
  const stats = m.flows.years[String(year)];
  const previous = m.flows.years[String(year - 1)];
  const partial = year === m.flows.meta.years[1] && !!previous && stats.reporters < 0.9 * previous.reporters;
  return `${stats.reporters} countries reported${partial ? ' (partial year)' : ''}`;
}

function describeFlow(m: Model, year: number, originId: number, importerId: number): SelectedFeature | null {
  const origin = m.countries.get(originId);
  const importer = m.countries.get(importerId);
  if (!origin || !importer) return null;
  const rec = (m.byYear.get(year) ?? []).find((r) => r[1] === originId && r[2] === importerId);
  const properties: Record<string, string | number> = {};
  if (rec) {
    const tonnes = rec[3];
    const imports = importsIn(m, importer, year);
    const outflow = outflowIn(m, origin, year);
    properties['Quantity'] = `${fmt(tonnes)} t`;
    properties['Reported by'] = `${importer.name} (the importer)`;
    if (imports) properties[`Share of importer's total`] = `${fmtPct(tonnes, imports)} of ${fmt(imports)} t`;
    if (outflow) properties[`Share of origin's total`] = `${fmtPct(tonnes, outflow)} of ${fmt(outflow)} t`;
    properties['FAOSTAT flag'] = flagText(m.flows.meta, rec[4] ?? 'A');
  } else {
    properties['Quantity'] = `No flow of ${fmt(m.flows.meta.floorTonnes)} t or more reported`;
  }
  const production = productionIn(m, origin, year);
  if (growsIn(m, origin, year)) {
    properties['Origin'] = production
      ? `Grows coffee: ${fmt(production)} t produced`
      : 'Grows coffee (no production figure this year)';
  } else {
    properties['Origin'] = `Re-export: FAOSTAT has no coffee production for ${origin.name} in ${year}`;
  }
  properties[`Coverage ${year}`] = coverageText(m, year);
  return {
    title: `${origin.name} → ${importer.name}`,
    subtitle: `${year} · green coffee · importer-reported`,
    properties,
    citation: m.flows.meta.citations.trade,
    url: m.flows.meta.urls.trade,
  };
}

function describeCountry(m: Model, year: number, id: number): SelectedFeature | null {
  const c = m.countries.get(id);
  if (!c) return null;
  const yearFlows = m.byYear.get(year) ?? [];
  const list = (recs: FlowRecord[], partner: 1 | 2) =>
    recs
      .slice(0, 3)
      .map((r) => `${m.countries.get(r[partner])?.label ?? r[partner]} ${fmt(r[3])} t`)
      .join(' · ');
  const inbound = yearFlows.filter((r) => r[2] === id);
  const outbound = yearFlows.filter((r) => r[1] === id);
  const imports = importsIn(m, c, year);
  const outflow = outflowIn(m, c, year);
  const production = productionIn(m, c, year);

  const properties: Record<string, string | number> = {};
  properties['Imports (own report)'] = imports === null ? `No report for ${year}` : `${fmt(imports)} t`;
  if (inbound.length) properties['Largest origins'] = list(inbound, 1);
  properties['Shipped out'] = outflow ? `${fmt(outflow)} t, as importers report it` : 'Nothing reported by importers';
  if (outbound.length) properties['Largest destinations'] = list(outbound, 2);
  if (production !== null) {
    properties['Production'] = `${fmt(production)} t (${flagText(m.meta, productionFlagIn(m, c, year))})`;
  } else {
    properties['Production'] = growsIn(m, c, year) ? 'No figure this year' : 'None in FAOSTAT';
  }
  if (production && suspectIn(c, year) && c.prodSuspect) {
    properties['Production not drawn to scale'] = c.prodSuspect.reason;
  }
  if (c.plottedAt) properties['Plotted at'] = `${c.plottedAt} (historical FAOSTAT area)`;
  properties[`Coverage ${year}`] = coverageText(m, year);

  const usesProduction = c.prod !== undefined;
  return {
    title: c.name,
    subtitle: `${year} · green coffee${c.plottedAt ? ' · historical area' : ''}`,
    properties,
    citation: usesProduction ? `${m.meta.citations.trade} ${m.meta.citations.production}` : m.meta.citations.trade,
    url: m.meta.urls.trade,
  };
}

// ── View ─────────────────────────────────────────────────────────────────────

export default defineView({
  id: 'coffee-trade-flows',
  category: 'coffee',
  order: 36,
  title: 'Green Coffee Trade Flows (Bean Belt to Cup)',
  shortTitle: 'Coffee Trade Flows',
  badge: 'FAOSTAT',
  subtitle:
    'Who ships green coffee to whom, 1986–2024: every origin-to-importer pair of 100 t or more as a great-circle arc, with each country’s production and total imports. Germany grows no coffee and is still one of the ten largest origins.',
  tags: ['coffee', 'trade', 'flows', 'agriculture', 'time-series'],
  source: {
    label:
      'FAO. 2025. FAOSTAT: Detailed trade matrix; Crops and livestock products. [Accessed on 2 December 2026]. https://www.fao.org/faostat/en/#data Licence: CC-BY-4.0. Country points: Natural Earth.',
    url: 'https://www.fao.org/faostat/en/#data/TM',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [-28, 24], zoom: 1.75, pitch: 0 },
  },
  controls: [
    {
      id: 'year',
      type: 'range',
      label: 'Year',
      min: FIRST_YEAR,
      max: LAST_YEAR,
      step: 1,
      defaultValue: DEFAULT_YEAR,
      format: (v) => (v === LAST_YEAR ? `${v} (partial)` : String(v)),
    },
    {
      id: 'minTonnes',
      type: 'range',
      label: 'Minimum flow',
      min: 0,
      max: FLOOR_STEPS.length - 1,
      step: 1,
      defaultValue: DEFAULT_FLOOR_STEP,
      format: (v) => `≥ ${fmt(FLOOR_STEPS[Math.round(v)] ?? FLOOR_STEPS[0])} t`,
    },
    {
      id: 'flowType',
      type: 'select',
      label: 'Flows',
      options: [
        { value: 'all', label: 'All flows' },
        { value: 'producers', label: 'From producers' },
        { value: 'reexports', label: 'Re-exports only (origin grows no coffee)' },
      ],
      defaultValue: 'all',
    },
    {
      id: 'showProduction',
      type: 'toggle',
      label: 'Production bubbles',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Arc colour = origin · width = tonnes',
    stops: [
      { color: COLOR.southAmerica, label: 'South America' },
      { color: COLOR.northAmerica, label: 'North & Central America, Caribbean' },
      { color: COLOR.africa, label: 'Africa' },
      { color: COLOR.asiaPacific, label: 'Asia, Oceania & other growers' },
      { color: COLOR.reexport, label: 'Re-export: origin has no FAOSTAT coffee production that year' },
      {
        color: `radial-gradient(circle, transparent 0 2.4px, var(--fg) 3px)`,
        label: 'Ring: all the green coffee a country reported importing',
      },
      {
        color: `conic-gradient(${COLOR.southAmerica} 0 25%, ${COLOR.northAmerica} 0 50%, ${COLOR.africa} 0 75%, ${COLOR.asiaPacific} 0)`,
        label: 'Disc: production, in the origin’s colour',
      },
      { color: COLOR.unscaled, label: 'Grey disc: production figure not drawn to scale (click it)' },
      {
        color: 'var(--fg-muted)',
        label:
          'Tonnes are importer-reported, so a country that files no report shows no imports. Early years have fewer reporting countries (62 in 1986, 116 in 2000, 150 in 2023), and 2024 is partial (116).',
      },
    ],
  },
  // Each bookmark sets the year its figures belong to and the filters they are read under.
  bookmarks: [
    {
      label: 'Brazil — the widest fan',
      description:
        '2.50 Mt of the 7.18 Mt reported for 2024 so far: Germany 486,572 t, United States 452,983 t, Italy 238,272 t, Japan 130,210 t. Brazil grew 3.39 Mt that year.',
      camera: { center: [-49.56, -12.1], zoom: 2.3, pitch: 0 },
      controls: { year: 2024, minTonnes: floorStep(1000), flowType: 'all', showProduction: true },
    },
    {
      label: 'Vietnam — the second fan',
      description:
        '1.07 Mt in 2024, from a 2.02 Mt harvest: Germany 181,783 t, Italy 132,785 t, Spain 110,050 t, Japan 97,331 t.',
      camera: { center: [105.39, 21.72], zoom: 2.5, pitch: 0 },
      controls: { year: 2024, minTonnes: floorStep(1000), flowType: 'all', showProduction: true },
    },
    {
      label: 'Germany — the origin that grows nothing',
      description:
        'Imports 1.16 Mt in 2024, second to the United States (1.35 Mt), and sends 236,276 t back out green: the ninth-largest origin, ahead of India. Only re-exports are drawn; Poland takes 80,335 t.',
      camera: { center: [9.68, 50.96], zoom: 4.1, pitch: 0 },
      controls: { year: 2024, minTonnes: floorStep(1000), flowType: 'reexports' },
    },
    {
      label: 'Belgium — in and out again',
      description:
        '277,977 t in and 159,229 t out again in 2024, 71,618 t of it to France. Only re-exports are drawn. Before 2000 the reporter is Belgium-Luxembourg.',
      camera: { center: [4.8, 50.79], zoom: 4.9, pitch: 0 },
      controls: { year: 2024, minTonnes: floorStep(1000), flowType: 'reexports' },
    },
    {
      label: 'Norway — two origins',
      description:
        '29,385 t in 2023, 76 % of it from Brazil (13,773 t) and Colombia (8,609 t), then Guatemala, Kenya and Honduras. Flows of 500 t or more are drawn.',
      camera: { center: [9.68, 61.36], zoom: 3.9, pitch: 0 },
      controls: { year: 2023, minTonnes: floorStep(500), flowType: 'all' },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading FAOSTAT green coffee flows…');
    const [flowsFile, countriesFile] = await Promise.all([
      fetchCachedJson<FlowsFile>(dataUrl('coffee-flows.json')),
      fetchCachedJson<CountriesFile>(dataUrl('coffee-countries.json')),
    ]);
    const model = getModel(flowsFile, countriesFile);
    let state = readState(controls, model.meta);
    let selection: Selection | null = null;

    const removeAll = () => {
      for (const id of ALL_LAYERS) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      if (map.getSource(ARC_SRC)) map.removeSource(ARC_SRC);
      if (map.getSource(NODE_SRC)) map.removeSource(NODE_SRC);
    };
    removeAll();

    map.addSource(ARC_SRC, { type: 'geojson', data: buildArcs(model, state.year) });
    map.addSource(NODE_SRC, { type: 'geojson', data: buildNodes(model, state.year) });

    map.addLayer({
      id: ARC_LAYER,
      type: 'line',
      source: ARC_SRC,
      filter: arcFilter(state),
      layout: { 'line-cap': 'round', 'line-sort-key': ['get', 't'] },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ARC_WIDTH,
        'line-opacity': ['get', 'op'],
      },
    });

    const productionVisibility = state.showProduction ? 'visible' : 'none';
    map.addLayer({
      id: PROD_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: ['>', ['get', 'prod'], 0],
      layout: { visibility: productionVisibility, 'circle-sort-key': ['-', 0, ['get', 'prod']] },
      paint: {
        'circle-radius': bubbleRadius('prod'),
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.3,
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 1.2,
        'circle-stroke-opacity': 0.95,
      },
    });
    map.addLayer({
      id: PROD_UNSCALED_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: ['==', ['get', 'unscaled'], 1],
      layout: { visibility: productionVisibility },
      paint: {
        'circle-radius': 6,
        'circle-color': COLOR.unscaled,
        'circle-opacity': 0.75,
        'circle-stroke-color': COLOR.ringCasing,
        'circle-stroke-width': 1,
      },
    });

    map.addLayer({
      id: IMPORT_CASING_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: ['>', ['get', 'imp'], 0],
      paint: {
        'circle-radius': bubbleRadius('imp'),
        'circle-color': COLOR.ringCasing,
        'circle-opacity': 0,
        'circle-stroke-color': COLOR.ringCasing,
        'circle-stroke-width': 3,
        'circle-stroke-opacity': 0.4,
      },
    });
    map.addLayer({
      id: IMPORT_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: ['>', ['get', 'imp'], 0],
      layout: { 'circle-sort-key': ['-', 0, ['get', 'imp']] },
      paint: {
        'circle-radius': bubbleRadius('imp'),
        'circle-color': COLOR.ring,
        'circle-opacity': 0.05,
        'circle-stroke-color': COLOR.ring,
        'circle-stroke-width': 1.3,
        'circle-stroke-opacity': 0.9,
      },
    });

    map.addLayer({
      id: NODE_LAYER,
      type: 'circle',
      source: NODE_SRC,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.5, 5, 2.6],
        'circle-color': COLOR.ring,
        'circle-stroke-color': COLOR.ringCasing,
        'circle-stroke-width': 0.8,
      },
    });

    // Raster basemaps carry no glyphs, and a text layer without them is a style error.
    const font = basemapFont(map);
    if (font) {
      map.addLayer({
        id: LABEL_LAYER,
        type: 'symbol',
        source: NODE_SRC,
        // The 32 largest traders are named at world zoom, more as the camera closes in.
        filter: ['<=', ['get', 'rank'], ['step', ['zoom'], 32, 3, 70, 4.5, 400]],
        layout: {
          'text-field': ['get', 'label'],
          'text-font': font,
          'text-size': ['interpolate', ['linear'], ['zoom'], 1, 9.5, 5, 12.5],
          'text-offset': [0, 0.7],
          'text-anchor': 'top',
          'text-max-width': 8,
          'symbol-sort-key': ['-', 0, ['get', 'weight']],
        },
        paint: {
          'text-color': '#f8fafc',
          'text-halo-color': '#0b1220',
          'text-halo-width': 1.4,
        },
      });
    }

    const reportStatus = () => {
      const stats = model.flows.years[String(state.year)];
      let shown = 0;
      let shownTonnes = 0;
      for (const rec of model.byYear.get(state.year) ?? []) {
        if (rec[3] < state.minTonnes || !matchesType(model, rec, state.flowType)) continue;
        shown += 1;
        shownTonnes += rec[3];
      }
      const kind =
        state.flowType === 'producers' ? ' from producers' : state.flowType === 'reexports' ? ' re-exported' : '';
      onStatus(
        `${state.year} · ${coverageText(model, state.year)} · ${fmt(shown)} of ${fmt(stats.pairs)} flows${kind} ` +
          `≥ ${fmt(state.minTonnes)} t · ${fmtPct(shownTonnes, stats.tonnes)} of ${fmtMt(stats.tonnes)}`
      );
    };
    reportStatus();

    const describe = (sel: Selection) =>
      sel.kind === 'country'
        ? describeCountry(model, state.year, sel.m49)
        : describeFlow(model, state.year, sel.origin, sel.importer);

    const select = (sel: Selection) => {
      selection = sel;
      onSelect(describe(sel));
    };

    const nearestNode = (e: MapMouseEvent, layers: string[], pad: number): number | null => {
      const present = layers.filter((id) => map.getLayer(id));
      if (!present.length) return null;
      const box: [PointLike, PointLike] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      let best: number | null = null;
      let bestDistance = Infinity;
      for (const feature of map.queryRenderedFeatures(box, { layers: present })) {
        const country = model.countries.get(Number(feature.properties?.m49));
        if (!country) continue;
        const p = map.project([country.lon, country.lat]);
        const distance = Math.hypot(p.x - e.point.x, p.y - e.point.y);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = country.m49;
        }
      }
      return best;
    };

    const clearSelection = () => {
      if (!selection) return;
      selection = null;
      onSelect(null);
    };

    // One handler for every layer: a country's dot wins, then an arc, then the bubble under the pointer.
    const onClick = (e: MapMouseEvent) => {
      // A click in the space around the globe resolves to the horizon, where a query would pick up
      // whatever sits on the limb. Such a point does not project back to where the pointer is.
      const back = map.project(e.lngLat);
      if (Math.hypot(back.x - e.point.x, back.y - e.point.y) > 2) return clearSelection();

      const dot = nearestNode(e, [NODE_LAYER], 6);
      if (dot !== null) return select({ kind: 'country', m49: dot });

      if (map.getLayer(ARC_LAYER)) {
        const box: [PointLike, PointLike] = [
          [e.point.x - 4, e.point.y - 4],
          [e.point.x + 4, e.point.y + 4],
        ];
        const arc = map.queryRenderedFeatures(box, { layers: [ARC_LAYER] })[0];
        if (arc?.properties) {
          return select({ kind: 'flow', origin: Number(arc.properties.o), importer: Number(arc.properties.i) });
        }
      }

      const bubble = nearestNode(e, [IMPORT_LAYER, PROD_LAYER, PROD_UNSCALED_LAYER], 0);
      if (bubble !== null) return select({ kind: 'country', m49: bubble });

      // A click on open map drops the selection, so a later year change does not reopen the inspector.
      clearSelection();
    };

    const hoverLayers = [ARC_LAYER, PROD_LAYER, PROD_UNSCALED_LAYER, IMPORT_LAYER, NODE_LAYER];
    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', onClick);
    for (const id of hoverLayers) {
      map.on('mouseenter', id, onEnter);
      map.on('mouseleave', id, onLeave);
    }

    return {
      update(next) {
        const previous = state;
        state = readState(next, model.meta);
        if (state.year !== previous.year) {
          (map.getSource(ARC_SRC) as GeoJSONSource | undefined)?.setData(buildArcs(model, state.year));
          (map.getSource(NODE_SRC) as GeoJSONSource | undefined)?.setData(buildNodes(model, state.year));
          // Keep an open inspector on the same country or pair, in the new year.
          if (selection) onSelect(describe(selection));
        }
        if (map.getLayer(ARC_LAYER)) map.setFilter(ARC_LAYER, arcFilter(state));
        for (const id of [PROD_LAYER, PROD_UNSCALED_LAYER]) {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', state.showProduction ? 'visible' : 'none');
          }
        }
        reportStatus();
      },
      cleanup() {
        map.off('click', onClick);
        for (const id of hoverLayers) {
          map.off('mouseenter', id, onEnter);
          map.off('mouseleave', id, onLeave);
        }
        map.getCanvas().style.cursor = '';
        removeAll();
      },
    };
  },
});
