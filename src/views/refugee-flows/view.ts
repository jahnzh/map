import type { Feature, FeatureCollection } from 'geojson';
import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  MapMouseEvent,
  PointLike,
} from 'maplibre-gl';
import { BASEMAP_LIST } from '../../lib/basemaps';
import {
  dataUrl,
  defineView,
  fetchCachedJson,
  greatCircleArcSegments,
  type ControlValues,
  type SelectedFeature,
} from '../../lib/view-types';

// ── Data files written by pipelines/build_refugee_flows.py ───────────────────

/** `other` is UNHCR's "Other people in need of international protection" column, left out when 0. */
type FlowRecord = [year: number, origin: string, asylum: string, refugees: number, other?: number];

interface SourceMeta {
  citation: string;
  termsUrl: string;
  recordUrl: string;
  years: [number, number];
  midYear: number | null;
  asOf: string;
  floor: number;
}

interface YearStats {
  refugees: number;
  pairs: number;
  kept: number;
  keptRefugees: number;
  small: number;
  unknownOrigin: number;
  stateless: number;
  sameCode: number;
  noAsylum: number;
  other: number;
  otherPairs: number;
  otherKept: number;
  otherOrigins: Record<string, number>;
}

interface FlowsFile {
  meta: SourceMeta;
  years: Record<string, YearStats>;
  flows: FlowRecord[];
}

type ByYear = Record<string, number>;

interface Country {
  iso3: string;
  name: string; // the name in UNHCR's file
  label: string; // that name when short, else Natural Earth's short name
  lon: number;
  lat: number;
  region: string;
  subregion: string;
  host?: number[];
  abroad?: number[];
  hostUnknown?: ByYear;
  hostStateless?: ByYear;
  hostSame?: ByYear;
  hostOther?: ByYear;
  abroadOther?: ByYear;
  unrwa?: ByYear;
  note?: string;
}

interface CountriesFile {
  meta: SourceMeta & { unrwa: { citation: string } };
  countries: Country[];
}

interface Footnote {
  years: number[];
  about: string; // R = the Refugees column, O = other people in need of international protection
  asylum?: string;
  origin?: string;
  text: string;
}

interface NotesFile {
  meta: { citation: string };
  notes: Footnote[];
}

// ── Layers ───────────────────────────────────────────────────────────────────

const ARC_SRC = 'refugee-flows-arcs-src';
const NODE_SRC = 'refugee-flows-nodes-src';
const ARC_CASING_LAYER = 'refugee-flows-arcs-casing';
const ARC_LAYER = 'refugee-flows-arcs';
const HOST_CASING_LAYER = 'refugee-flows-hosts-casing';
const HOST_LAYER = 'refugee-flows-hosts';
const NODE_LAYER = 'refugee-flows-nodes';
const LABEL_LAYER = 'refugee-flows-labels';
const ALL_LAYERS = [LABEL_LAYER, NODE_LAYER, HOST_LAYER, HOST_CASING_LAYER, ARC_LAYER, ARC_CASING_LAYER];

// ── Colours (shared by the legend and the paint expressions) ─────────────────

// Five hues for five regions of origin. Regions whose arcs share the most map (Africa, Western Asia,
// the rest of Asia, Europe) hold the pairs that stay apart under red-green colour blindness; the one
// weak pair, blue and violet, is given to Western Asia and the Americas, whose arcs seldom meet.
const COLOR = {
  africa: '#eb6263',
  westAsia: '#338ced',
  restAsia: '#d28e05',
  europe: '#00a888',
  americas: '#9887ef',
  ring: '#f8fafc',
  ringCasing: '#0f172a',
};

function originColor(c: Country): string {
  if (c.region === 'Africa') return COLOR.africa;
  if (c.region === 'Europe') return COLOR.europe;
  if (c.region === 'Americas') return COLOR.americas;
  if (c.subregion === 'Western Asia') return COLOR.westAsia;
  return COLOR.restAsia;
}

// ── Controls ─────────────────────────────────────────────────────────────────

const FIRST_YEAR = 1980;
const LAST_YEAR = 2026;
/** UNHCR's figures for this year are a mid-year stock (30 June), the others end-year ones. */
const MID_YEAR = 2026;
const DEFAULT_YEAR = 2024;
// The minimum-size slider steps through these head counts; the data file's own floor is the first.
const FLOOR_STEPS = [1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];
/** The slider position that stands for a head count, as a bookmark has to give it. */
const floorStep = (people: number) => FLOOR_STEPS.indexOf(people);
const DEFAULT_FLOOR_STEP = floorStep(1000);

interface ViewState {
  year: number;
  minPeople: number;
  showHosts: boolean;
  addOther: boolean;
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const fmtM = (n: number) => `${(n / 1e6).toFixed(2)} M`;
const fmtPct = (part: number, whole: number) => `${((part / whole) * 100).toFixed(1)} %`;

function readState(controls: ControlValues, meta: SourceMeta): ViewState {
  const year = Math.round(Number(controls.year ?? DEFAULT_YEAR));
  const step = Math.round(Number(controls.minPeople ?? DEFAULT_FLOOR_STEP));
  return {
    year: Math.max(meta.years[0], Math.min(meta.years[1], year)),
    minPeople: FLOOR_STEPS[Math.max(0, Math.min(FLOOR_STEPS.length - 1, step))],
    showHosts: Boolean(controls.showHosts ?? true),
    addOther: Boolean(controls.addOther ?? false),
  };
}

// ── Model: the three files indexed for per-year lookups ──────────────────────

interface Model {
  flows: FlowsFile;
  meta: SourceMeta;
  countries: Map<string, Country>;
  byYear: Map<number, FlowRecord[]>;
  notes: NotesFile;
  unrwaCitation: string;
  firstYear: number;
}

const models = new WeakMap<FlowsFile, Model>();

function getModel(flows: FlowsFile, countries: CountriesFile, notes: NotesFile): Model {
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
      meta: flows.meta,
      countries: new Map(countries.countries.map((c) => [c.iso3, c])),
      byYear,
      notes,
      unrwaCitation: countries.meta.unrwa.citation,
      firstYear: flows.meta.years[0],
    };
    models.set(flows, model);
  }
  return model;
}

const sparse = (table: ByYear | undefined, year: number) => table?.[String(year)] ?? 0;
const hostIn = (m: Model, c: Country, year: number) => c.host?.[year - m.firstYear] ?? 0;
const abroadIn = (m: Model, c: Country, year: number) => c.abroad?.[year - m.firstYear] ?? 0;

/** The head count an arc stands for: refugees, plus the other column when the toggle is on. */
const people = (rec: FlowRecord, addOther: boolean) => rec[3] + (addOther ? (rec[4] ?? 0) : 0);
const hostPeople = (m: Model, c: Country, year: number, addOther: boolean) =>
  hostIn(m, c, year) + (addOther ? sparse(c.hostOther, year) : 0);
const abroadPeople = (m: Model, c: Country, year: number, addOther: boolean) =>
  abroadIn(m, c, year) + (addOther ? sparse(c.abroadOther, year) : 0);

/** The year's pairs that reach the file's floor under the current measure, largest first. */
function yearFlows(m: Model, year: number, addOther: boolean): FlowRecord[] {
  const floor = m.meta.floor;
  return (m.byYear.get(year) ?? [])
    .filter((rec) => people(rec, addOther) >= floor)
    .sort((a, b) => people(b, addOther) - people(a, addOther));
}

const isMidYear = (m: Model, year: number) => year === m.meta.midYear;
const yearLabel = (m: Model, year: number) => (isMidYear(m, year) ? `mid-${year}` : String(year));

function stockDate(m: Model, year: number): string {
  if (!isMidYear(m, year)) return `31 December ${year}`;
  const [y, month, day] = m.meta.asOf.split('-').map(Number);
  const monthName = new Date(Date.UTC(y, month - 1, day)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
  return `${day} ${monthName} ${y}`;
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

// Width grows with the square root of the head count, so the largest arc (Afghanistan → Iran,
// 3.75 million in 2023) is about eleven times as wide as a 1,000-person one instead of 3,750 times.
const arcWidth = (n: number) => 0.6 + 7.4 * Math.sqrt(Math.min(n, 4_000_000) / 3_500_000);
const arcOpacity = (n: number) => Math.max(0.3, Math.min(0.92, 0.3 + 0.19 * (Math.log10(n) - 3)));

function buildArcs(m: Model, year: number, addOther: boolean): FeatureCollection {
  const features: Feature[] = [];
  for (const rec of yearFlows(m, year, addOther)) {
    const origin = m.countries.get(rec[1]);
    const asylum = m.countries.get(rec[2]);
    if (!origin || !asylum) continue;
    const n = people(rec, addOther);
    features.push({
      type: 'Feature',
      geometry: {
        type: 'MultiLineString',
        coordinates: greatCircleArcSegments(
          [origin.lon, origin.lat],
          [asylum.lon, asylum.lat],
          arcSteps(origin, asylum)
        ),
      },
      properties: {
        o: rec[1],
        a: rec[2],
        n,
        color: originColor(origin),
        w: arcWidth(n),
        op: arcOpacity(n),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function buildNodes(m: Model, year: number, addOther: boolean): FeatureCollection {
  // The largest arc that starts or ends in each country: the minimum-size slider hides a dot with it.
  const largestArc = new Map<string, number>();
  for (const rec of yearFlows(m, year, addOther)) {
    const n = people(rec, addOther);
    for (const code of [rec[1], rec[2]]) {
      if (n > (largestArc.get(code) ?? 0)) largestArc.set(code, n);
    }
  }
  const rows: { c: Country; host: number; arc: number; weight: number }[] = [];
  for (const c of m.countries.values()) {
    const host = hostPeople(m, c, year, addOther);
    const arc = largestArc.get(c.iso3) ?? 0;
    if (!(host > 0 || arc > 0)) continue;
    rows.push({ c, host, arc, weight: Math.max(host, abroadPeople(m, c, year, addOther)) });
  }
  const rank = new Map([...rows].sort((a, b) => b.weight - a.weight).map((r, index) => [r.c.iso3, index + 1]));
  return {
    type: 'FeatureCollection',
    features: rows.map(({ c, host, arc, weight }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: {
        iso3: c.iso3,
        label: c.label,
        host,
        arc,
        weight,
        rank: rank.get(c.iso3) ?? rows.length,
        color: originColor(c),
      },
    })),
  };
}

// ── Paint helpers ────────────────────────────────────────────────────────────

/** Ring radius in pixels: area proportional to the people hosted, growing gently with zoom. */
function bubbleRadius(): ExpressionSpecification {
  const at = (k: number): ExpressionSpecification => ['max', 1.6, ['*', k, ['sqrt', ['get', 'host']]]];
  return ['interpolate', ['linear'], ['zoom'], 1, at(0.0072), 4, at(0.0175), 7, at(0.031)];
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

// Each arc is drawn half its width to the right of its great circle, seen from origin to asylum.
// Sudan → South Sudan and South Sudan → Sudan share one great circle; this lays them side by side.
const ARC_OFFSET: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  1,
  ['+', 0.3, ['*', 0.35, ['get', 'w']]],
  3,
  ['+', 0.4, ['*', 0.5, ['get', 'w']]],
  6,
  ['+', 0.5, ['*', 0.8, ['get', 'w']]],
];

/*
 * On the satellite photograph the ground has every colour an arc can have, and a thin arc
 * at 30 % sinks into desert or forest. There the arcs get a dark edge underneath and a
 * higher opacity floor. On the other basemaps, whose ground is flat or pale, they are
 * drawn as they are.
 */
const IMAGERY_ARC_FLOOR = 0.55;
const ARC_CASING_OPACITY = 0.22;
const ARC_CASING_WIDTH: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  1,
  ['+', 1, ['*', 0.7, ['get', 'w']]],
  3,
  ['+', 1, ['get', 'w']],
  6,
  ['+', 1, ['*', 1.6, ['get', 'w']]],
];

/**
 * True on a dark raster basemap: a picture, not flat vector ground. The map does not say
 * which basemap it shows, so the bundled raster styles are told apart by their sources.
 */
function onDarkImagery(map: MapLibreMap): boolean {
  const sources = map.getStyle()?.sources ?? {};
  return BASEMAP_LIST.some(
    ({ style, theme }) =>
      theme === 'dark' && typeof style !== 'string' && Object.keys(style.sources).every((id) => id in sources)
  );
}

const arcFilter = (s: ViewState): FilterSpecification => ['>=', ['get', 'n'], s.minPeople];
const hostFilter = (s: ViewState): FilterSpecification => ['>=', ['get', 'host'], s.minPeople];

/** A dot stays while the country has a ring drawn or an arc drawn. */
function nodeFilter(s: ViewState): FilterSpecification {
  const hasArc: ExpressionSpecification = ['>=', ['get', 'arc'], s.minPeople];
  return s.showHosts ? ['any', hasArc, ['>=', ['get', 'host'], s.minPeople]] : hasArc;
}

/** The 32 largest are named at world zoom, more as the camera closes in. */
function labelFilter(s: ViewState): FilterSpecification {
  return ['all', nodeFilter(s), ['<=', ['get', 'rank'], ['step', ['zoom'], 32, 3, 70, 4.5, 400]]] as FilterSpecification;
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

type Selection = { kind: 'country'; iso3: string } | { kind: 'flow'; origin: string; asylum: string };

const OTHER = 'other people in need of international protection';

/** UNHCR's footnotes that bear on a host, or on one origin within it, in a year. */
function footnotes(m: Model, year: number, s: ViewState, asylum: string | null, origin: string | null): string[] {
  const out: string[] = [];
  for (const note of m.notes.notes) {
    if (!note.years.includes(year)) continue;
    if (!note.about.includes('R') && !s.addOther) continue;
    const onHost = !!asylum && note.asylum === asylum && (!note.origin || !origin || note.origin === origin);
    const onOrigin = !note.asylum && !!note.origin && note.origin === (origin ?? asylum);
    if (onHost || onOrigin) out.push(note.text);
  }
  return out;
}

function addNotes(properties: Record<string, string | number>, notes: string[]): void {
  notes.forEach((text, index) => {
    properties[index === 0 ? 'UNHCR note' : `UNHCR note ${index + 1}`] = text;
  });
}

function recordUrl(m: Model, year: number, params: string): string {
  return `${m.meta.recordUrl}&year=${year}&${params}`;
}

function citation(m: Model, withNotes: boolean, withUnrwa = false): string {
  return [m.meta.citation, withUnrwa ? m.unrwaCitation : '', withNotes ? m.notes.meta.citation : `Terms: ${m.meta.termsUrl}`]
    .filter(Boolean)
    .join(' ');
}

/** What the inspector's figures count: the toggle adds the other column to arcs, rings and lists. */
const subtitle = (m: Model, s: ViewState) =>
  `${yearLabel(m, s.year)} · refugees under UNHCR’s mandate${s.addOther ? `, plus ${OTHER}` : ''}`;

function describeFlow(m: Model, s: ViewState, originId: string, asylumId: string): SelectedFeature | null {
  const origin = m.countries.get(originId);
  const asylum = m.countries.get(asylumId);
  if (!origin || !asylum) return null;
  const year = s.year;
  const rec = (m.byYear.get(year) ?? []).find((r) => r[1] === originId && r[2] === asylumId);
  const properties: Record<string, string | number> = {};
  const refugees = rec?.[3] ?? 0;
  const other = rec?.[4] ?? 0;
  if (rec) {
    properties['Refugees'] = fmt(refugees);
    if (other) properties['Other category'] = `${fmt(other)} ${OTHER}${s.addOther ? ', added to the arc' : ', not in the arc'}`;
    const abroad = abroadIn(m, origin, year);
    const hosted = hostIn(m, asylum, year);
    if (refugees && abroad) properties['Of the origin’s refugees'] = `${fmtPct(refugees, abroad)} of ${fmt(abroad)}`;
    if (refugees && hosted) properties['Of the host’s refugees'] = `${fmtPct(refugees, hosted)} of ${fmt(hosted)}`;
  } else {
    properties['Refugees'] = `Fewer than ${fmt(m.meta.floor)}, or none recorded`;
  }
  properties['Counted on'] = `${stockDate(m, year)}: people living there then, not arrivals that year`;
  const notes = footnotes(m, year, s, asylumId, originId);
  addNotes(properties, notes);
  return {
    title: `${origin.name} → ${asylum.name}`,
    subtitle: subtitle(m, s),
    properties,
    citation: citation(m, notes.length > 0),
    url: recordUrl(m, year, `coo=${originId}&coa=${asylumId}`),
  };
}

function describeCountry(m: Model, s: ViewState, id: string): SelectedFeature | null {
  const c = m.countries.get(id);
  if (!c) return null;
  const year = s.year;
  const flows = yearFlows(m, year, s.addOther);
  const list = (recs: FlowRecord[], partner: 1 | 2) =>
    recs
      .slice(0, 3)
      .map((r) => `${m.countries.get(r[partner])?.label ?? r[partner]} ${fmt(people(r, s.addOther))}`)
      .join(' · ');
  const inbound = flows.filter((r) => r[2] === id);
  const outbound = flows.filter((r) => r[1] === id);
  const hosted = hostIn(m, c, year);
  const abroad = abroadIn(m, c, year);
  const hostedOther = sparse(c.hostOther, year);
  const abroadOther = sparse(c.abroadOther, year);
  const unknown = sparse(c.hostUnknown, year);
  const stateless = sparse(c.hostStateless, year);
  const same = sparse(c.hostSame, year);
  const unrwa = sparse(c.unrwa, year);

  const properties: Record<string, string | number> = {};
  properties['Refugees hosted'] = hosted ? fmt(hosted) : 'None recorded';
  if (hostedOther) properties['Other category hosted'] = `${fmt(hostedOther)} ${OTHER}${s.addOther ? ', added to the ring' : ', not in the ring'}`;
  const both = s.addOther ? ' (both columns)' : '';
  if (inbound.length) properties['Largest origins'] = list(inbound, 1) + both;
  if (unknown) properties['Origin unknown'] = `${fmt(unknown)}, in the ring, on no arc`;
  if (stateless) properties['Origin stateless'] = `${fmt(stateless)}, in the ring, on no arc`;
  if (same) properties['Origin given as the host'] = `${fmt(same)}, in the ring, on no arc`;
  if (unrwa) properties['Not counted here'] = `${fmt(unrwa)} Palestine refugees registered with UNRWA in ${c.name}`;
  properties['Refugees from here'] = abroad ? `${fmt(abroad)} in other countries` : 'None recorded abroad';
  if (abroadOther) properties['Other category abroad'] = `${fmt(abroadOther)} ${OTHER}`;
  if (outbound.length) properties['Largest hosts'] = list(outbound, 2) + both;
  properties['Counted on'] = stockDate(m, year);
  if (c.note) properties['Country code'] = c.note;
  const notes = footnotes(m, year, s, id, null);
  addNotes(properties, notes);

  return {
    title: c.name,
    subtitle: subtitle(m, s),
    properties,
    citation: citation(m, notes.length > 0, unrwa > 0),
    url: recordUrl(m, year, `coa=${id}&coo_all=true`),
  };
}

// ── View ─────────────────────────────────────────────────────────────────────

// Every bookmark names the year its figures belong to and resets the other three controls.
const bookmarkControls = (year: number): ControlValues => ({
  year,
  minPeople: floorStep(1000),
  showHosts: true,
  addOther: false,
});

export default defineView({
  id: 'refugee-flows',
  category: 'society',
  order: 41,
  title: 'Refugee Flows, 1980–2025',
  shortTitle: 'Refugee Flows',
  badge: 'UNHCR',
  subtitle:
    'Where refugees from each country were living at the end of every year from 1980 to 2025, and at mid-2026: every origin-to-asylum pair of 1,000 people or more as a great-circle arc, with a ring for all the refugees a country hosts. The thickest arcs are short: five of the six largest in 2024 end in the country next door.',
  tags: ['refugees', 'displacement', 'flows', 'unhcr', 'time-series'],
  source: {
    label:
      'UNHCR Refugee Population Statistics Database: end-year figures 1980–2025 and mid-2026 figures, from the Humanitarian Data Exchange (CC BY 3.0 IGO), with UNHCR’s footnotes from its API (CC BY 4.0; terms of use: unhcr.org/what-we-do/data-and-publications/data-and-statistics/terms-use-datasets). UNHCR has not endorsed this map. Country points: Natural Earth.',
    url: 'https://data.humdata.org/dataset/unhcr-population-data-for-world',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [38, 26], zoom: 2.1, pitch: 0 },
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
      format: (v) => (v === MID_YEAR ? `mid-${v}` : `end of ${v}`),
    },
    {
      id: 'minPeople',
      type: 'range',
      label: 'Minimum size (arcs and rings)',
      min: 0,
      max: FLOOR_STEPS.length - 1,
      step: 1,
      defaultValue: DEFAULT_FLOOR_STEP,
      format: (v) => `≥ ${fmt(FLOOR_STEPS[Math.round(v)] ?? FLOOR_STEPS[0])} people`,
    },
    {
      id: 'showHosts',
      type: 'toggle',
      label: 'Host rings',
      defaultValue: true,
    },
    {
      id: 'addOther',
      type: 'toggle',
      label: 'Add other people in need of international protection',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Arc = refugees from one country living in another · colour = region of origin · width = people',
    stops: [
      { color: COLOR.africa, label: 'Africa' },
      { color: COLOR.westAsia, label: 'Western Asia (Syria, Iraq, Türkiye, Yemen, the Caucasus)' },
      { color: COLOR.restAsia, label: 'Rest of Asia, and Oceania' },
      { color: COLOR.europe, label: 'Europe' },
      { color: COLOR.americas, label: 'Americas' },
      {
        color: `radial-gradient(circle, transparent 0 2.4px, var(--fg) 3px)`,
        label: 'Ring: all refugees under UNHCR’s mandate living in the country, whatever their origin',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Counted: refugees under UNHCR’s mandate, which includes people in refugee-like situations. Each figure is a head count on 31 December (30 June for 2026): people living in the country then, not people who arrived that year. An arc sits to the right of its path, seen from the origin.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Left out: asylum-seekers, people displaced inside their own country, stateless people who are not refugees, pairs under 1,000 people, and Palestine refugees registered with UNRWA. UNHCR’s file holds none of the 5.9 million UNRWA counted in Jordan, Lebanon, Syria and the State of Palestine in 2024; click one of those countries for its figure.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'No arc: refugees whose origin UNHCR gives as unknown or stateless. They are in the host’s ring: 16.8 % of all refugees in 1980, 9.3 % in 2000, 0.7 % in 2024.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'The toggle adds UNHCR’s separate column “other people in need of international protection”, where most displaced Venezuelans are counted: 5.88 million in 2024, against 370,169 Venezuelan refugees. From 2025 it also holds 1.03 million Afghans (879,500 of them in Iran), most of whom UNHCR had counted in its refugee figure until then.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Source: UNHCR Refugee Population Statistics Database, CC BY 3.0 IGO. UNHCR has not endorsed this map.',
      },
    ],
  },
  bookmarks: [
    {
      label: 'Afghanistan’s two borders, 2024',
      description:
        '3.48 million Afghans in Iran and 1.56 million in Pakistan at the end of 2024: the largest and third-largest arcs on the map.',
      camera: { center: [62, 33], zoom: 3.7, pitch: 0 },
      controls: bookmarkControls(2024),
    },
    {
      label: 'Pakistan, 1990',
      description:
        '3,253,000 Afghans in Pakistan and 3,061,110 in Iran at the end of 1990: 6.31 million in the two countries next door.',
      camera: { center: [64, 32], zoom: 3.7, pitch: 0 },
      controls: bookmarkControls(1990),
    },
    {
      label: 'Syria and Türkiye, 2024',
      description:
        '2.90 million Syrians in Türkiye, 755,426 in Lebanon and 611,473 in Jordan. Jordan’s ring leaves out 2.37 million Palestine refugees registered with UNRWA.',
      camera: { center: [37, 37], zoom: 4.3, pitch: 0 },
      controls: bookmarkControls(2024),
    },
    {
      label: 'Eastern Chad, 2024',
      description:
        '1.11 million Sudanese in Chad, which hosts 1.28 million refugees in all: the sixth-largest host in the world.',
      camera: { center: [22, 13], zoom: 4.1, pitch: 0 },
      controls: bookmarkControls(2024),
    },
    {
      label: 'Great Lakes, 1994',
      description:
        'At the end of 1994: 1,252,837 Rwandans in today’s DR Congo, 626,196 in Tanzania and 278,092 in Burundi.',
      camera: { center: [29, -2], zoom: 4.6, pitch: 0 },
      controls: bookmarkControls(1994),
    },
    {
      label: 'Germany, 2024',
      description:
        'Third-largest host with 2.75 million, after Iran (3.49 million) and Türkiye (2.94 million): 1.21 million from Ukraine and 725,102 from Syria.',
      camera: { center: [10, 51], zoom: 3.6, pitch: 0 },
      controls: bookmarkControls(2024),
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading UNHCR refugee figures…');
    const [flowsFile, countriesFile, notesFile] = await Promise.all([
      fetchCachedJson<FlowsFile>(dataUrl('refugee-flows.json')),
      fetchCachedJson<CountriesFile>(dataUrl('refugee-countries.json')),
      fetchCachedJson<NotesFile>(dataUrl('refugee-notes.json')),
    ]);
    const model = getModel(flowsFile, countriesFile, notesFile);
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

    map.addSource(ARC_SRC, { type: 'geojson', data: buildArcs(model, state.year, state.addOther) });
    map.addSource(NODE_SRC, { type: 'geojson', data: buildNodes(model, state.year, state.addOther) });

    const imagery = onDarkImagery(map);
    if (imagery) {
      map.addLayer({
        id: ARC_CASING_LAYER,
        type: 'line',
        source: ARC_SRC,
        filter: arcFilter(state),
        layout: { 'line-cap': 'round', 'line-sort-key': ['get', 'n'] },
        paint: {
          'line-color': COLOR.ringCasing,
          'line-width': ARC_CASING_WIDTH,
          'line-offset': ARC_OFFSET,
          'line-opacity': ARC_CASING_OPACITY,
        },
      });
    }
    map.addLayer({
      id: ARC_LAYER,
      type: 'line',
      source: ARC_SRC,
      filter: arcFilter(state),
      layout: { 'line-cap': 'round', 'line-sort-key': ['get', 'n'] },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ARC_WIDTH,
        'line-offset': ARC_OFFSET,
        'line-opacity': imagery ? ['max', IMAGERY_ARC_FLOOR, ['get', 'op']] : ['get', 'op'],
      },
    });

    const hostVisibility = state.showHosts ? 'visible' : 'none';
    map.addLayer({
      id: HOST_CASING_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: hostFilter(state),
      layout: { visibility: hostVisibility },
      paint: {
        'circle-radius': bubbleRadius(),
        'circle-color': COLOR.ringCasing,
        'circle-opacity': 0,
        // The white ring vanishes on white land, so the dark casing has to carry it there.
        'circle-stroke-color': COLOR.ringCasing,
        'circle-stroke-width': 3.2,
        'circle-stroke-opacity': 0.85,
      },
    });
    map.addLayer({
      id: HOST_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: hostFilter(state),
      layout: { visibility: hostVisibility, 'circle-sort-key': ['-', 0, ['get', 'host']] },
      paint: {
        'circle-radius': bubbleRadius(),
        'circle-color': COLOR.ring,
        'circle-opacity': 0.07,
        'circle-stroke-color': COLOR.ring,
        'circle-stroke-width': 1.3,
        'circle-stroke-opacity': 0.9,
      },
    });

    map.addLayer({
      id: NODE_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: nodeFilter(state),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.6, 5, 2.8],
        'circle-color': ['get', 'color'],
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
        filter: labelFilter(state),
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
      let shownPeople = 0;
      for (const rec of yearFlows(model, state.year, state.addOther)) {
        const n = people(rec, state.addOther);
        if (n < state.minPeople) continue;
        shown += 1;
        shownPeople += n;
      }
      const whole = stats.refugees + (state.addOther ? stats.other : 0);
      const counted = state.addOther
        ? `${fmtM(stats.refugees)} refugees + ${fmtM(stats.other)} ${OTHER}`
        : `${fmtM(stats.refugees)} refugees under UNHCR’s mandate`;
      const unplaced = stats.noAsylum ? ` · ${fmt(stats.noAsylum)} with no country of asylum given are not drawn` : '';
      onStatus(
        `${yearLabel(model, state.year)} · ${counted} · ${fmt(shown)} arcs ≥ ${fmt(state.minPeople)} ` +
          `hold ${fmtPct(shownPeople, whole)}${unplaced}`
      );
    };
    reportStatus();

    const describe = (sel: Selection) =>
      sel.kind === 'country'
        ? describeCountry(model, state, sel.iso3)
        : describeFlow(model, state, sel.origin, sel.asylum);

    const select = (sel: Selection) => {
      selection = sel;
      onSelect(describe(sel));
    };

    const nearestNode = (e: MapMouseEvent, layers: string[], pad: number): string | null => {
      const present = layers.filter((id) => map.getLayer(id));
      if (!present.length) return null;
      const box: [PointLike, PointLike] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      let best: string | null = null;
      let bestDistance = Infinity;
      for (const feature of map.queryRenderedFeatures(box, { layers: present })) {
        const country = model.countries.get(String(feature.properties?.iso3));
        if (!country) continue;
        const p = map.project([country.lon, country.lat]);
        const distance = Math.hypot(p.x - e.point.x, p.y - e.point.y);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = country.iso3;
        }
      }
      return best;
    };

    const clearSelection = () => {
      if (!selection) return;
      selection = null;
      onSelect(null);
    };

    // One handler for every layer: a country's dot wins, then an arc, then the ring under the pointer.
    const onClick = (e: MapMouseEvent) => {
      // A click in the space around the globe resolves to the horizon, where a query would pick up
      // whatever sits on the limb. Such a point does not project back to where the pointer is.
      const back = map.project(e.lngLat);
      if (Math.hypot(back.x - e.point.x, back.y - e.point.y) > 2) return clearSelection();

      const dot = nearestNode(e, [NODE_LAYER], 6);
      if (dot !== null) return select({ kind: 'country', iso3: dot });

      if (map.getLayer(ARC_LAYER)) {
        const box: [PointLike, PointLike] = [
          [e.point.x - 4, e.point.y - 4],
          [e.point.x + 4, e.point.y + 4],
        ];
        // The widest arc under the pointer: the one the eye is on.
        const arcs = map.queryRenderedFeatures(box, { layers: [ARC_LAYER] });
        const arc = arcs.sort((a, b) => Number(b.properties?.n ?? 0) - Number(a.properties?.n ?? 0))[0];
        if (arc?.properties) {
          return select({ kind: 'flow', origin: String(arc.properties.o), asylum: String(arc.properties.a) });
        }
      }

      const ring = nearestNode(e, [HOST_LAYER], 0);
      if (ring !== null) return select({ kind: 'country', iso3: ring });

      // A click on open map drops the selection, so a later year change does not reopen the inspector.
      clearSelection();
    };

    const hoverLayers = [ARC_LAYER, HOST_LAYER, NODE_LAYER];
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
        const measureChanged = state.year !== previous.year || state.addOther !== previous.addOther;
        if (measureChanged) {
          (map.getSource(ARC_SRC) as GeoJSONSource | undefined)?.setData(
            buildArcs(model, state.year, state.addOther)
          );
          (map.getSource(NODE_SRC) as GeoJSONSource | undefined)?.setData(
            buildNodes(model, state.year, state.addOther)
          );
        }
        for (const id of [ARC_CASING_LAYER, ARC_LAYER]) {
          if (map.getLayer(id)) map.setFilter(id, arcFilter(state));
        }
        for (const id of [HOST_CASING_LAYER, HOST_LAYER]) {
          if (!map.getLayer(id)) continue;
          map.setFilter(id, hostFilter(state));
          map.setLayoutProperty(id, 'visibility', state.showHosts ? 'visible' : 'none');
        }
        if (map.getLayer(NODE_LAYER)) map.setFilter(NODE_LAYER, nodeFilter(state));
        if (map.getLayer(LABEL_LAYER)) map.setFilter(LABEL_LAYER, labelFilter(state));
        // Keep an open inspector on the same country or pair, under the new year and measure.
        if (measureChanged && selection) onSelect(describe(selection));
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
