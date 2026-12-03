import type { Feature, FeatureCollection } from 'geojson';
import type {
  ExpressionSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  MapMouseEvent,
  PointLike,
} from 'maplibre-gl';
import { onDarkImagery } from '../../lib/basemaps';
import {
  dataUrl,
  defineView,
  fetchCachedJson,
  greatCircleArcSegments,
  type ControlValues,
  type SelectedFeature,
} from '../../lib/view-types';
import { CROP_OPTIONS } from './crop-options';

// ── Data files written by pipelines/build_crop_origins.py ────────────────────

type MeasureKey = 'cal' | 'pro' | 'fat' | 'wgt';
/** Per cent of the food supply from foreign crops: posterior mean, 2.5 %, 97.5 %, raw minimum, raw maximum. */
type DependenceRow = [mean: number, lo: number, hi: number, min: number, max: number];

interface Region {
  code: string;
  name: string;
  group: string;
  lon: number;
  lat: number;
  countries: number;
  drawn: number;
  crops: number;
}

interface Crop {
  id: string;
  name: string; // the paper's name for the crop
  species: string;
  regions: string[];
  refs: string;
  items: string[]; // FAOSTAT item names
  world: number; // FAOSTAT's World figure, tonnes
  listed: number;
  note?: string;
  top: [m49: number, tonnes: number, flag: string][];
}

interface Country {
  m49: number;
  name: string; // today's FAOSTAT area name
  label: string; // Natural Earth short name
  paper?: string; // the paper's name, where it differs
  lon: number;
  lat: number;
  regions: string[];
  poly: 0 | 1;
  dep?: Record<MeasureKey, DependenceRow>;
}

interface DataFile {
  meta: {
    paper: { citation: string; url: string; dependenceYears: string; worldMean: Record<MeasureKey, number> };
    faostat: { citation: string; url: string; year: number; flags: Record<string, string> };
    counts: { paperCrops: number; crops: number; dependenceRowsInPaper: number };
  };
  regions: Region[];
  crops: Crop[];
  countries: Country[];
}

// ── Layers ───────────────────────────────────────────────────────────────────

const POLY_SRC = 'crop-origins-countries-src';
const DOT_SRC = 'crop-origins-dots-src';
const ARC_SRC = 'crop-origins-arcs-src';
const NODE_SRC = 'crop-origins-nodes-src';

const FILL_LAYER = 'crop-origins-fill';
const STRIPE_LAYER = 'crop-origins-stripes';
const DEP_LAYER = 'crop-origins-dependence';
const BORDER_LAYER = 'crop-origins-borders';
const DOT_LAYER = 'crop-origins-dots';
const DEP_DOT_LAYER = 'crop-origins-dependence-dots';
const ARC_LAYER = 'crop-origins-arcs';
const ANCHOR_LAYER = 'crop-origins-anchors';
const PRODUCER_CASING_LAYER = 'crop-origins-producers-casing';
const PRODUCER_LAYER = 'crop-origins-producers';
const LABEL_LAYER = 'crop-origins-labels';

const ORIGIN_LAYERS = [
  FILL_LAYER,
  STRIPE_LAYER,
  DOT_LAYER,
  ARC_LAYER,
  ANCHOR_LAYER,
  PRODUCER_CASING_LAYER,
  PRODUCER_LAYER,
  LABEL_LAYER,
];
const DEPENDENCE_LAYERS = [DEP_LAYER, DEP_DOT_LAYER];
const ALL_LAYERS = [...ORIGIN_LAYERS, ...DEPENDENCE_LAYERS, BORDER_LAYER];
const ALL_SOURCES = [POLY_SRC, DOT_SRC, ARC_SRC, NODE_SRC];
const STRIPE_PREFIX = 'crop-origins-stripe-';

// ── Colours (shared by the legend and the paint expressions) ─────────────────

/** The paper's 23 regions in the order of its tables: code, colour, legend label. */
const REGIONS: [code: string, color: string, label: string][] = [
  ['CAF', '#f97316', 'Central Africa'],
  ['EAF', '#ef4444', 'East Africa'],
  ['IOI', '#fda4af', 'Indian Ocean Islands'],
  ['SAF', '#b7791f', 'Southern Africa'],
  ['WAF', '#fde047', 'West Africa'],
  ['CAR', '#2dd4bf', 'Caribbean'],
  ['CAM', '#bef264', 'Central America & Mexico'],
  ['NAM', '#22c55e', 'North America'],
  ['SAM-A', '#84cc16', 'Andean South America'],
  ['SAM-Tem', '#0d9488', 'Temperate South America'],
  ['SAM-Tro', '#15803d', 'Tropical South America'],
  ['CAS', '#a5b4fc', 'Central Asia'],
  ['EAS', '#0ea5e9', 'East Asia'],
  ['SAS', '#3b82f6', 'South Asia'],
  ['SEA', '#22d3ee', 'Southeast Asia'],
  ['WAS', '#7c3aed', 'West Asia'],
  ['SEM', '#e879f9', 'South & East Mediterranean'],
  ['EEU-N', '#f9a8d4', 'North Eastern Europe'],
  ['EEU-S', '#e11d48', 'South Eastern Europe'],
  ['WEU-N', '#949400', 'North Western Europe'],
  ['WEU-S', '#fdba74', 'South Western Europe'],
  ['PAC-ANZ', '#64748b', 'Australia & New Zealand'],
  ['PAC-T', '#d6d3d1', 'Tropical Pacific'],
];
const REGION_COLOR = new Map(REGIONS.map(([code, color]) => [code, color]));
const UNKNOWN_REGION = '#475569';
const regionColor = (code: string) => REGION_COLOR.get(code) ?? UNKNOWN_REGION;

const OPACITY_ORIGIN = 0.82;
const OPACITY_OTHER = 0.16;
/** On the satellite photograph a 16 % tint is lost in the ground's own colours. */
const OPACITY_OTHER_IMAGERY = 0.36;

/** Dependence ramp: the colours at 0, 25, 50, 75 and 100 per cent, blended in between. */
const DEP_STOPS: [value: number, color: string][] = [
  [0, '#2c1160'],
  [25, '#721f81'],
  [50, '#cd4071'],
  [75, '#fd9a6a'],
  [100, '#fcfdbf'],
];
const NO_FIGURE = '#475569';
const RING = '#f8fafc';
const CASING = '#0b1220';

// ── Controls ─────────────────────────────────────────────────────────────────

type Mode = 'origin' | 'dependence';

const MEASURES: { value: MeasureKey; label: string }[] = [
  { value: 'cal', label: 'Calories' },
  { value: 'pro', label: 'Protein' },
  { value: 'fat', label: 'Fat' },
  { value: 'wgt', label: 'Food weight' },
];
const measureLabel = (key: MeasureKey) => MEASURES.find((m) => m.value === key)?.label ?? key;

const DEFAULT_CROP = 'coffee';

interface ViewState {
  crop: Crop;
  mode: Mode;
  measure: MeasureKey;
}

const fmt = (n: number) => (n >= 10 ? Math.round(n).toLocaleString('en-US') : String(n));
const pct = (n: number) => `${n.toFixed(1)} %`;

function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// ── Model: the data file indexed for lookups ─────────────────────────────────

interface Model {
  data: DataFile;
  crops: Map<string, Crop>;
  countries: Map<number, Country>;
  regions: Map<string, Region>;
  /** Countries the paper places in more than one region; all of them have a polygon. */
  multi: Country[];
}

const models = new WeakMap<DataFile, Model>();

function getModel(data: DataFile): Model {
  let model = models.get(data);
  if (!model) {
    model = {
      data,
      crops: new Map(data.crops.map((c) => [c.id, c])),
      countries: new Map(data.countries.map((c) => [c.m49, c])),
      regions: new Map(data.regions.map((r) => [r.code, r])),
      multi: data.countries.filter((c) => c.regions.length > 1),
    };
    models.set(data, model);
  }
  return model;
}

function readState(controls: ControlValues, m: Model): ViewState {
  const crop = m.crops.get(String(controls.crop ?? DEFAULT_CROP)) ?? m.crops.get(DEFAULT_CROP) ?? m.data.crops[0];
  const measure = String(controls.measure ?? 'cal');
  return {
    crop,
    mode: controls.mode === 'dependence' ? 'dependence' : 'origin',
    measure: MEASURES.some((x) => x.value === measure) ? (measure as MeasureKey) : 'cal',
  };
}

const regionNames = (m: Model, codes: string[]) => codes.map((code) => m.regions.get(code)?.name ?? code);
const share = (crop: Crop, tonnes: number) => (tonnes / crop.world) * 100;
/** The crop's regions that the country sits in: empty when it grows the crop away from them. */
const homeRegions = (crop: Crop, c: Country) => c.regions.filter((code) => crop.regions.includes(code));

// ── Striped fills for countries in several regions ───────────────────────────

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Bit i of the mask is set when the country's i-th region is one of the selected crop's regions. */
const stripeId = (codes: string[], mask: number) => `${STRIPE_PREFIX}${codes.join('+')}-${mask}`;

/** Diagonal stripes, one colour per region, strong where the mask marks the region and faint elsewhere. */
function stripeImage(
  codes: string[],
  mask: number,
  faint: number
): { width: number; height: number; data: Uint8Array } {
  const size = codes.length > 2 ? 32 : 16; // powers of two tile without a seam
  const data = new Uint8Array(size * size * 4);
  const colors = codes.map((code) => hexToRgb(regionColor(code)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const band = Math.floor((((x + y) % size) * codes.length) / size);
      const [r, g, b] = colors[band];
      const at = (y * size + x) * 4;
      data[at] = r;
      data[at + 1] = g;
      data[at + 2] = b;
      data[at + 3] = Math.round(255 * (mask & (1 << band) ? OPACITY_ORIGIN : faint));
    }
  }
  return { width: size, height: size, data };
}

function stripeMask(crop: Crop, c: Country): number {
  let mask = 0;
  c.regions.forEach((code, index) => {
    if (crop.regions.includes(code)) mask |= 1 << index;
  });
  return mask;
}

// ── Paint expressions ────────────────────────────────────────────────────────

/** Colour by the single region code in a feature's `regions` property. */
const REGION_MATCH = [
  'match',
  ['get', 'regions'],
  ...REGIONS.flatMap(([code, color]) => [code, color]),
  UNKNOWN_REGION,
] as unknown as ExpressionSpecification;

const SINGLE_REGION = ['!', ['in', ',', ['get', 'regions']]] as unknown as ExpressionSpecification;

function originOpacity(crop: Crop, faint: number): ExpressionSpecification {
  return ['case', ['in', ['get', 'regions'], ['literal', crop.regions]], OPACITY_ORIGIN, faint];
}

function stripePattern(m: Model, crop: Crop): ExpressionSpecification {
  const pairs = m.multi.flatMap((c) => [c.m49, stripeId(c.regions, stripeMask(crop, c))]);
  const fallback = m.multi.length ? stripeId(m.multi[0].regions, 0) : '';
  return ['match', ['get', 'm49'], ...pairs, fallback] as unknown as ExpressionSpecification;
}

function dependenceColor(measure: MeasureKey): ExpressionSpecification {
  return [
    'case',
    ['has', measure],
    ['interpolate', ['linear'], ['get', measure], ...DEP_STOPS.flat()],
    NO_FIGURE,
  ] as unknown as ExpressionSpecification;
}

/** One opacity for every country, so a country without a figure is painted in the legend's grey. */
const DEPENDENCE_OPACITY = 0.86;

/** Producer disc radius in pixels: area proportional to the share of world production. */
function producerRadius(): ExpressionSpecification {
  const at = (k: number): ExpressionSpecification => ['max', 3, ['*', k, ['sqrt', ['get', 'share']]]];
  return ['interpolate', ['linear'], ['zoom'], 1, at(1.7), 4, at(3.3), 7, at(5.2)];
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
  ['*', 1.5, ['get', 'w']],
];

// ── GeoJSON builders ─────────────────────────────────────────────────────────

const DEG = Math.PI / 180;

function arcSteps(from: [number, number], to: [number, number]): number {
  const cos =
    Math.sin(from[1] * DEG) * Math.sin(to[1] * DEG) +
    Math.cos(from[1] * DEG) * Math.cos(to[1] * DEG) * Math.cos((to[0] - from[0]) * DEG);
  const degrees = Math.acos(Math.max(-1, Math.min(1, cos))) / DEG;
  return Math.max(6, Math.min(64, Math.ceil(degrees / 2.5)));
}

/** Countries with no 1:110m polygon, as points carrying what the polygons carry. */
function buildDots(m: Model): FeatureCollection {
  const features: Feature[] = [];
  for (const c of m.countries.values()) {
    if (c.poly || c.regions.length === 0) continue;
    const properties: Record<string, string | number> = { m49: c.m49, regions: c.regions.join(',') };
    if (c.dep) for (const { value } of MEASURES) properties[value] = c.dep[value][0];
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [c.lon, c.lat] }, properties });
  }
  return { type: 'FeatureCollection', features };
}

/** One arc from each of the crop's regions to each top producer that lies outside them. */
function buildArcs(m: Model, crop: Crop): FeatureCollection {
  const features: Feature[] = [];
  const opacity = Math.max(0.36, 0.82 / Math.sqrt(crop.regions.length));
  for (const [m49, tonnes] of crop.top) {
    const c = m.countries.get(m49);
    if (!c || homeRegions(crop, c).length) continue;
    const percent = share(crop, tonnes);
    for (const code of crop.regions) {
      const region = m.regions.get(code);
      if (!region) continue;
      const from: [number, number] = [region.lon, region.lat];
      const to: [number, number] = [c.lon, c.lat];
      features.push({
        type: 'Feature',
        geometry: { type: 'MultiLineString', coordinates: greatCircleArcSegments(from, to, arcSteps(from, to)) },
        properties: { r: code, m49, share: percent, color: regionColor(code), w: 0.9 + 0.85 * Math.sqrt(percent), op: opacity },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** The crop's region markers and its top producers. */
function buildNodes(m: Model, crop: Crop): FeatureCollection {
  const features: Feature[] = [];
  for (const code of crop.regions) {
    const region = m.regions.get(code);
    if (!region) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [region.lon, region.lat] },
      properties: { kind: 'anchor', code, text: region.name, color: regionColor(code), textColor: RING, order: 0 },
    });
  }
  crop.top.forEach(([m49, tonnes], index) => {
    const c = m.countries.get(m49);
    if (!c) return;
    const home = homeRegions(crop, c);
    const percent = share(crop, tonnes);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: {
        kind: 'producer',
        m49,
        share: percent,
        home: home.length ? 1 : 0,
        color: home.length ? regionColor(home[0]) : RING,
        text: `${c.label}\n${pct(percent)}`,
        textColor: RING,
        order: index + 1,
      },
    });
  });
  return { type: 'FeatureCollection', features };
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

/** The basemap's first label layer: the country fills go under it, so place names stay readable. */
function firstSymbolLayer(map: MapLibreMap): string | undefined {
  return map.getStyle()?.layers?.find((layer) => layer.type === 'symbol')?.id;
}

// ── Inspector ────────────────────────────────────────────────────────────────

type Selection =
  | { kind: 'country'; m49: number }
  | { kind: 'producer'; m49: number }
  | { kind: 'arc'; code: string; m49: number }
  | { kind: 'region'; code: string };

const PAPER_SHORT = 'Khoury et al. 2016, Proc. R. Soc. B 283: 20160792, doi:10.1098/rspb.2016.0792';

function flagText(m: Model, flags: string): string {
  return flags
    .split('+')
    .map((flag) => (m.data.meta.faostat.flags[flag] ? `${flag} · ${m.data.meta.faostat.flags[flag]}` : flag))
    .join('; ');
}

function placement(m: Model, crop: Crop, c: Country): string {
  const home = homeRegions(crop, c);
  if (home.length) return `Inside ${listNames(regionNames(m, home))}, one of the crop’s primary regions`;
  if (!c.regions.length) return 'Not in the paper’s Table S2';
  return `In ${listNames(regionNames(m, c.regions))}, outside the crop’s primary regions`;
}

function productionRows(m: Model, crop: Crop, c: Country, properties: Record<string, string | number>): boolean {
  const year = m.data.meta.faostat.year;
  const rank = crop.top.findIndex((row) => row[0] === c.m49);
  if (rank < 0) return false;
  const [, tonnes, flag] = crop.top[rank];
  properties[`${crop.name}, production ${year}`] = `${fmt(tonnes)} t (rank ${rank + 1})`;
  properties['Share of world production'] = `${pct(share(crop, tonnes))} of ${fmt(crop.world)} t`;
  properties['FAOSTAT item'] = crop.items.join(' + ');
  properties['FAOSTAT flag'] = flagText(m, flag);
  properties['Countries with a FAOSTAT figure'] = crop.listed;
  return true;
}

function describeProducer(m: Model, s: ViewState, m49: number): SelectedFeature | null {
  const c = m.countries.get(m49);
  if (!c || s.mode !== 'origin') return null;
  const properties: Record<string, string | number> = {};
  if (!productionRows(m, s.crop, c, properties)) return null;
  properties['Primary regions of diversity'] = listNames(regionNames(m, s.crop.regions));
  properties['This country'] = placement(m, s.crop, c);
  if (s.crop.note) properties['Crop match'] = s.crop.note;
  return {
    title: `${c.name}: ${s.crop.name}`,
    subtitle: `One of the five largest producers · FAOSTAT ${m.data.meta.faostat.year}`,
    properties,
    citation: `${m.data.meta.faostat.citation} Regions: ${PAPER_SHORT}.`,
    url: m.data.meta.faostat.url,
  };
}

function describeArc(m: Model, s: ViewState, code: string, m49: number): SelectedFeature | null {
  const c = m.countries.get(m49);
  const region = m.regions.get(code);
  if (!c || !region || s.mode !== 'origin' || !s.crop.regions.includes(code)) return null;
  const properties: Record<string, string | number> = {
    'What the arc shows':
      'A primary region of diversity of the crop, linked to one of its five largest producers today. It is not a trade flow or a route by which the crop spread.',
  };
  if (!productionRows(m, s.crop, c, properties)) return null;
  properties['Primary regions of diversity'] = listNames(regionNames(m, s.crop.regions));
  if (s.crop.refs) properties['Sources for the regions (Table S1)'] = s.crop.refs;
  return {
    title: `${region.name} → ${c.name}`,
    subtitle: `${s.crop.name} · primary region to producer`,
    properties,
    citation: `${PAPER_SHORT}. ${m.data.meta.faostat.citation}`,
    url: m.data.meta.paper.url,
  };
}

function describeRegion(m: Model, s: ViewState, code: string): SelectedFeature | null {
  const region = m.regions.get(code);
  if (!region) return null;
  const crops = m.data.crops.filter((crop) => crop.regions.includes(code)).map((crop) => crop.name);
  const properties: Record<string, string | number> = {
    'Countries (Table S2)': region.countries,
    'Crops with this region (Table S1)': `${region.crops} of ${m.data.meta.counts.paperCrops}`,
  };
  if (crops.length) properties[`In the crop list (${crops.length})`] = crops.join(', ');
  if (s.crop.regions.includes(code)) {
    properties[s.crop.name] = `Primary regions of diversity: ${listNames(regionNames(m, s.crop.regions))}`;
    if (s.crop.species) properties['Species (Table S1)'] = s.crop.species;
    if (s.crop.refs) properties['Sources for the regions (Table S1)'] = s.crop.refs;
  }
  properties['Where the marker sits'] =
    'At the mean of the member countries’ label points. The paper gives no point for a region.';
  return {
    title: region.name,
    subtitle: `Primary region of diversity · ${region.group}`,
    properties,
    citation: m.data.meta.paper.citation,
    url: m.data.meta.paper.url,
  };
}

function describeCountry(m: Model, s: ViewState, m49: number): SelectedFeature | null {
  const c = m.countries.get(m49);
  if (!c) return null;
  const years = m.data.meta.paper.dependenceYears;
  const properties: Record<string, string | number> = {};
  const names = regionNames(m, c.regions);
  if (names.length > 1) properties['Regions (Table S2 marks each)'] = listNames(names);
  else properties['Region (Table S2)'] = names[0] ?? 'Not in Table S2';
  if (c.paper) properties['In the paper as'] = c.paper;

  let usesFaostat = false;
  if (s.mode === 'origin') {
    properties[s.crop.name] = homeRegions(s.crop, c).length
      ? placement(m, s.crop, c)
      : `Primary regions of diversity: ${listNames(regionNames(m, s.crop.regions))}`;
    usesFaostat = productionRows(m, s.crop, c, properties);
  }
  const cropsHere = m.data.crops.filter((crop) => homeRegions(crop, c).length).map((crop) => crop.name);
  if (cropsHere.length) {
    const shown = cropsHere.slice(0, 12).join(', ');
    const more = cropsHere.length > 12 ? ` and ${cropsHere.length - 12} more` : '';
    properties[`Crops with a primary region here (${cropsHere.length} of ${m.data.crops.length} listed)`] = shown + more;
  }
  if (c.dep) {
    for (const { value, label } of MEASURES) {
      const [mean, lo, hi] = c.dep[value];
      properties[`${label} from foreign crops, ${years}`] = `${pct(mean)} (95 % interval ${lo.toFixed(1)}–${hi.toFixed(1)})`;
    }
    const [, , , min, max] = c.dep[s.measure];
    properties[`${measureLabel(s.measure)}: raw range`] =
      `${min.toFixed(1)}–${max.toFixed(1)} %, counting crops with no specified region as native, then as foreign`;
  } else {
    properties[`Food supply from foreign crops, ${years}`] = 'No figure in Table S6';
  }
  return {
    title: c.name,
    subtitle:
      s.mode === 'dependence'
        ? `Dependence on foreign crops · mean of ${years}`
        : names.length
          ? listNames(names)
          : 'No region in the paper',
    properties,
    citation: usesFaostat ? `${m.data.meta.paper.citation} ${m.data.meta.faostat.citation}` : m.data.meta.paper.citation,
    url: m.data.meta.paper.url,
  };
}

// ── View ─────────────────────────────────────────────────────────────────────

const stripeSwatch = (a: string, b: string) => `repeating-linear-gradient(135deg, ${a} 0 2px, ${b} 2px 4px)`;

export default defineView({
  id: 'crop-origins',
  category: 'coffee',
  order: 44,
  title: 'Where Your Food Came From (Crop Origins and Today’s Growers)',
  shortTitle: 'Crop Origins',
  badge: 'Khoury 2016 · FAOSTAT',
  subtitle:
    'Pick a crop: its primary regions of diversity light up, with arcs to the five countries that grow the most of it today. Potatoes and tomatoes are Andean, and China is the largest grower of both. A second mode shows how much of each country’s food supply comes from crops of other regions.',
  tags: ['food', 'crops', 'agriculture', 'origins', 'choropleth', 'flows'],
  source: {
    label:
      'Khoury et al. 2016, Proc. R. Soc. B, doi:10.1098/rspb.2016.0792 (data CC0). FAO. 2025. FAOSTAT: Crops and livestock products. [Accessed on 2 December 2026]. https://www.fao.org/faostat/en/#data/QCL Licence: CC-BY-4.0. Country shapes: Natural Earth.',
    url: 'https://doi.org/10.1098/rspb.2016.0792',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [12, 6], zoom: 1.7, pitch: 0 },
  },
  controls: [
    {
      id: 'crop',
      type: 'select',
      label: 'Crop',
      options: CROP_OPTIONS.map(([value, label]) => ({ value, label })),
      defaultValue: DEFAULT_CROP,
    },
    {
      id: 'mode',
      type: 'select',
      label: 'Show',
      options: [
        { value: 'origin', label: 'Origin and producers (FAOSTAT 2023)' },
        { value: 'dependence', label: 'Dependence on foreign crops (2009–2011)' },
      ],
      defaultValue: 'origin',
    },
    {
      id: 'measure',
      type: 'select',
      label: 'Measure (dependence mode)',
      options: MEASURES,
      defaultValue: 'cal',
    },
  ],
  legend: {
    title: 'Fill = primary region of diversity',
    stops: [
      ...REGIONS.map(([, color, label]) => ({ color, label })),
      {
        color: stripeSwatch(regionColor('SAM-A'), regionColor('SAM-Tro')),
        label:
          'Stripes: a country the paper places in two regions (Turkey in three), one colour per region. Only the stripes of the crop’s regions are strong',
      },
      {
        color: 'color-mix(in srgb, var(--fg) 22%, transparent)',
        label: 'Faint: not one of the selected crop’s primary regions',
      },
      {
        color: `radial-gradient(circle, transparent 0 2.4px, ${RING} 3px)`,
        label:
          'Ring: one of the crop’s five largest producers, area = share of world production (FAOSTAT 2023). Filled in the region’s colour when the grower lies inside one of the crop’s regions',
      },
      {
        color: `linear-gradient(90deg, ${regionColor('CAF')}, ${regionColor('WAF')})`,
        label:
          'Arc: from each of the crop’s regions to a top-five producer outside them, in the region’s colour. A link, not a trade flow or a route of spread',
      },
      { color: 'var(--fg-muted)', label: 'Small dot: a country too small for the 1:110m country shapes' },
      {
        color: DEP_STOPS[0][1],
        label: 'Dependence mode: 0 % of the food supply from crops of other regions',
      },
      { color: DEP_STOPS[1][1], label: '25 %' },
      { color: DEP_STOPS[2][1], label: '50 %' },
      { color: DEP_STOPS[3][1], label: '75 %' },
      { color: DEP_STOPS[4][1], label: '100 % (colours blend between these values)' },
      { color: NO_FIGURE, label: 'No figure in the paper’s Table S6' },
      {
        color: 'var(--fg-muted)',
        label:
          'Land with no fill is not in the paper’s country table (Greenland, Eritrea, Western Sahara), or is a Natural Earth unit without a country code (Somaliland, Northern Cyprus, Kosovo).',
      },
      {
        color: 'var(--fg-muted)',
        label:
          '“Primary regions of diversity” is the paper’s term: where a crop was first domesticated, where its variation has built up since, and where its wild relatives are richest. It is broader than the place of domestication.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'The crop list holds 92 of the paper’s 150 crops: those with an unambiguous match among FAOSTAT’s production items. 27 others carry only a “Not Specified” mark and no region; the dependence figures count them as a range (click a country).',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Production shares are FAOSTAT 2023 and dependence is the mean of 2009–2011. FAOSTAT has a figure only for countries that report a crop (four for quinoa).',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'FAO. 2025. FAOSTAT: Crops and livestock products. [Accessed on 2 December 2026]. https://www.fao.org/faostat/en/#data/QCL Licence: CC-BY-4.0.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Khoury et al. 2016. Origins of food crops connect countries worldwide. Proc. R. Soc. B 283: 20160792. doi:10.1098/rspb.2016.0792 (data: Zenodo record 5006466, CC0).',
      },
    ],
  },
  // Each bookmark sets the crop, mode and measure its figures belong to.
  bookmarks: [
    {
      label: 'The Andes — potato',
      description:
        'The paper gives the potato one primary region, Andean South America. In 2023 China grew 24.2 % of the world’s potatoes and India 15.6 %; no Andean country is in the top five.',
      camera: { center: [-72, -13], zoom: 2.6, pitch: 0 },
      controls: { crop: 'potatoes', mode: 'origin', measure: 'cal' },
    },
    {
      label: 'The Andes — tomato',
      description:
        'The tomato has the same single region. China grew 33.1 % of the 2023 crop, India 11.0 % and Türkiye 7.2 %.',
      camera: { center: [-72, -13], zoom: 2.6, pitch: 0 },
      controls: { crop: 'tomatoes', mode: 'origin', measure: 'cal' },
    },
    {
      label: 'Ethiopian highlands — coffee',
      description:
        'Coffee’s primary regions are Central, East and West Africa. Ethiopia, inside East Africa, grew 5.0 % of the 2023 crop; Brazil grew 30.2 % and Viet Nam 17.6 %.',
      camera: { center: [38, 8], zoom: 2.9, pitch: 0 },
      controls: { crop: 'coffee', mode: 'origin', measure: 'cal' },
    },
    {
      label: 'Côte d’Ivoire — cocoa',
      description:
        '35.6 % of the world’s cocoa beans in 2023, from a crop whose primary regions are Central America and Mexico and tropical South America. Ghana grew 12.8 %, Indonesia 12.3 %, Ecuador 7.3 % and Nigeria 6.8 %; of the five, only Ecuador lies in one of those regions.',
      camera: { center: [-5.5, 7.5], zoom: 3.3, pitch: 0 },
      controls: { crop: 'cocoa-beans', mode: 'origin', measure: 'cal' },
    },
    {
      label: 'Fertile Crescent — wheat',
      description:
        'Wheat’s primary regions are Central Asia, West Asia and the South and East Mediterranean. West Asia is a primary region for 42 of the paper’s 150 crops, more than any other. The largest growers in 2023 were China (17.2 %), India (13.9 %) and Russia (11.7 %).',
      camera: { center: [40, 36], zoom: 2.9, pitch: 0 },
      controls: { crop: 'wheat', mode: 'origin', measure: 'cal' },
    },
    {
      label: 'Australia — foreign calories',
      description:
        '95.7 % of Australia’s calories came from crops of other regions (mean of 2009–2011): the paper marks no crop in Australia and New Zealand. The United States 89.9 %, Norway 79.2 %, Germany 76.4 %; at the other end Cambodia 19.1 % and Bangladesh 20.0 %.',
      camera: { center: [134, -25], zoom: 2.6, pitch: 0 },
      controls: { mode: 'dependence', measure: 'cal' },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading crop origins…');
    const [data, polygons] = await Promise.all([
      fetchCachedJson<DataFile>(dataUrl('crop-origins.json')),
      fetchCachedJson<FeatureCollection>(dataUrl('crop-origins-countries.geojson')),
    ]);
    const model = getModel(data);
    let state = readState(controls, model);
    let selection: Selection | null = null;
    // The opacity of a region that is not one of the crop's own, for this basemap.
    const faint = onDarkImagery(map) ? OPACITY_OTHER_IMAGERY : OPACITY_OTHER;

    // Every stripe image a country could need: its regions, with each subset of them marked.
    const stripeImages = new Map<string, { codes: string[]; mask: number }>();
    for (const c of model.multi) {
      for (let mask = 0; mask < 1 << c.regions.length; mask++) {
        stripeImages.set(stripeId(c.regions, mask), { codes: c.regions, mask });
      }
    }

    const removeAll = () => {
      for (const id of ALL_LAYERS) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      for (const id of ALL_SOURCES) {
        if (map.getSource(id)) map.removeSource(id);
      }
      for (const id of stripeImages.keys()) {
        if (map.hasImage(id)) map.removeImage(id);
      }
    };
    removeAll();

    for (const [id, { codes, mask }] of stripeImages) {
      map.addImage(id, stripeImage(codes, mask, faint), { pixelRatio: 2 });
    }

    map.addSource(POLY_SRC, { type: 'geojson', data: polygons });
    map.addSource(DOT_SRC, { type: 'geojson', data: buildDots(model) });
    map.addSource(ARC_SRC, { type: 'geojson', data: buildArcs(model, state.crop) });
    map.addSource(NODE_SRC, { type: 'geojson', data: buildNodes(model, state.crop) });

    const show = (mode: Mode) => (state.mode === mode ? 'visible' : 'none');
    const under = firstSymbolLayer(map);

    map.addLayer(
      {
        id: FILL_LAYER,
        type: 'fill',
        source: POLY_SRC,
        filter: SINGLE_REGION,
        layout: { visibility: show('origin') },
        paint: { 'fill-color': REGION_MATCH, 'fill-opacity': originOpacity(state.crop, faint) },
      },
      under
    );
    map.addLayer(
      {
        id: STRIPE_LAYER,
        type: 'fill',
        source: POLY_SRC,
        filter: ['!', SINGLE_REGION],
        layout: { visibility: show('origin') },
        paint: { 'fill-pattern': stripePattern(model, state.crop) },
      },
      under
    );
    map.addLayer(
      {
        id: DEP_LAYER,
        type: 'fill',
        source: POLY_SRC,
        layout: { visibility: show('dependence') },
        paint: { 'fill-color': dependenceColor(state.measure), 'fill-opacity': DEPENDENCE_OPACITY },
      },
      under
    );
    map.addLayer(
      {
        id: BORDER_LAYER,
        type: 'line',
        source: POLY_SRC,
        paint: { 'line-color': CASING, 'line-width': 0.6, 'line-opacity': 0.55 },
      },
      under
    );

    const dotRadius: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 1, 2.2, 5, 4.5];
    map.addLayer({
      id: DOT_LAYER,
      type: 'circle',
      source: DOT_SRC,
      layout: { visibility: show('origin') },
      paint: {
        'circle-radius': dotRadius,
        'circle-color': REGION_MATCH,
        'circle-opacity': originOpacity(state.crop, faint),
        'circle-stroke-color': CASING,
        'circle-stroke-width': 0.6,
        'circle-stroke-opacity': 0.6,
      },
    });
    map.addLayer({
      id: DEP_DOT_LAYER,
      type: 'circle',
      source: DOT_SRC,
      layout: { visibility: show('dependence') },
      paint: {
        'circle-radius': dotRadius,
        'circle-color': dependenceColor(state.measure),
        'circle-opacity': DEPENDENCE_OPACITY,
        'circle-stroke-color': CASING,
        'circle-stroke-width': 0.6,
        'circle-stroke-opacity': 0.6,
      },
    });

    map.addLayer({
      id: ARC_LAYER,
      type: 'line',
      source: ARC_SRC,
      layout: { visibility: show('origin'), 'line-cap': 'round', 'line-sort-key': ['get', 'share'] },
      paint: { 'line-color': ['get', 'color'], 'line-width': ARC_WIDTH, 'line-opacity': ['get', 'op'] },
    });
    map.addLayer({
      id: PRODUCER_CASING_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: ['==', ['get', 'kind'], 'producer'],
      layout: { visibility: show('origin') },
      paint: {
        'circle-radius': producerRadius(),
        'circle-color': CASING,
        'circle-opacity': 0,
        'circle-stroke-color': CASING,
        'circle-stroke-width': 3.4,
        'circle-stroke-opacity': 0.45,
      },
    });
    map.addLayer({
      id: PRODUCER_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: ['==', ['get', 'kind'], 'producer'],
      layout: { visibility: show('origin'), 'circle-sort-key': ['-', 0, ['get', 'share']] },
      paint: {
        'circle-radius': producerRadius(),
        'circle-color': ['get', 'color'],
        'circle-opacity': ['case', ['==', ['get', 'home'], 1], 0.9, 0.2],
        'circle-stroke-color': RING,
        'circle-stroke-width': 1.6,
        'circle-stroke-opacity': 0.95,
      },
    });
    map.addLayer({
      id: ANCHOR_LAYER,
      type: 'circle',
      source: NODE_SRC,
      filter: ['==', ['get', 'kind'], 'anchor'],
      layout: { visibility: show('origin') },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3.2, 5, 5.5],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': CASING,
        'circle-stroke-width': 1.4,
      },
    });

    // Raster basemaps carry no glyphs, and a text layer without them is a style error.
    const font = basemapFont(map);
    if (font) {
      map.addLayer({
        id: LABEL_LAYER,
        type: 'symbol',
        source: NODE_SRC,
        layout: {
          visibility: show('origin'),
          'text-field': ['get', 'text'],
          'text-font': font,
          'text-size': ['interpolate', ['linear'], ['zoom'], 1, 10, 5, 13],
          'text-offset': [0, 0.8],
          'text-anchor': 'top',
          'text-max-width': 9,
          // Region names in capitals, so they read apart from the producers' two-line labels.
          'text-transform': ['case', ['==', ['get', 'kind'], 'anchor'], 'uppercase', 'none'],
          'text-letter-spacing': ['case', ['==', ['get', 'kind'], 'anchor'], 0.08, 0],
          'symbol-sort-key': ['get', 'order'],
        },
        paint: {
          'text-color': ['get', 'textColor'],
          'text-halo-color': CASING,
          'text-halo-width': 1.5,
        },
      });
    }

    const reportStatus = () => {
      const { meta } = model.data;
      if (state.mode === 'dependence') {
        onStatus(
          `${measureLabel(state.measure)} from foreign crops · mean of ${meta.paper.dependenceYears} · ` +
            `${meta.counts.dependenceRowsInPaper} countries · mean across countries ${pct(meta.paper.worldMean[state.measure])}`
        );
        return;
      }
      const crop = state.crop;
      const top = crop.top.reduce((sum, row) => sum + row[1], 0);
      onStatus(
        `${crop.name} · primary regions of diversity: ${listNames(regionNames(model, crop.regions))} · ` +
          `the ${crop.top.length} largest producers grew ${pct(share(crop, top))} in ${meta.faostat.year}`
      );
    };
    reportStatus();

    const describe = (sel: Selection): SelectedFeature | null => {
      if (sel.kind === 'region') return describeRegion(model, state, sel.code);
      const specific =
        sel.kind === 'producer'
          ? describeProducer(model, state, sel.m49)
          : sel.kind === 'arc'
            ? describeArc(model, state, sel.code, sel.m49)
            : null;
      // A producer or an arc of another crop falls back to its country.
      return specific ?? describeCountry(model, state, sel.m49);
    };

    const select = (sel: Selection) => {
      selection = sel;
      onSelect(describe(sel));
    };

    const clearSelection = () => {
      if (!selection) return;
      selection = null;
      onSelect(null);
    };

    const present = (layers: string[]) => layers.filter((id) => map.getLayer(id));

    const onClick = (e: MapMouseEvent) => {
      // A click in the space around the globe resolves to the horizon, where a query would pick up
      // whatever sits on the limb. Such a point does not project back to where the pointer is.
      const back = map.project(e.lngLat);
      if (Math.hypot(back.x - e.point.x, back.y - e.point.y) > 2) return clearSelection();

      if (state.mode === 'origin') {
        const pad = 5;
        const box: [PointLike, PointLike] = [
          [e.point.x - pad, e.point.y - pad],
          [e.point.x + pad, e.point.y + pad],
        ];
        const node = map.queryRenderedFeatures(box, { layers: present([ANCHOR_LAYER, PRODUCER_LAYER]) })[0];
        if (node?.properties) {
          return node.properties.kind === 'anchor'
            ? select({ kind: 'region', code: String(node.properties.code) })
            : select({ kind: 'producer', m49: Number(node.properties.m49) });
        }
        const arc = map.queryRenderedFeatures(box, { layers: present([ARC_LAYER]) })[0];
        if (arc?.properties) {
          return select({ kind: 'arc', code: String(arc.properties.r), m49: Number(arc.properties.m49) });
        }
      }

      const dotPad = 4;
      const dotBox: [PointLike, PointLike] = [
        [e.point.x - dotPad, e.point.y - dotPad],
        [e.point.x + dotPad, e.point.y + dotPad],
      ];
      const dotLayers = present(state.mode === 'origin' ? [DOT_LAYER] : [DEP_DOT_LAYER]);
      const fillLayers = present(state.mode === 'origin' ? [FILL_LAYER, STRIPE_LAYER] : [DEP_LAYER]);
      const country =
        map.queryRenderedFeatures(dotBox, { layers: dotLayers })[0] ??
        map.queryRenderedFeatures(e.point, { layers: fillLayers })[0];
      if (country?.properties) return select({ kind: 'country', m49: Number(country.properties.m49) });

      // A click on open map drops the selection, so a later control change does not reopen the inspector.
      clearSelection();
    };

    const hoverLayers = present([
      FILL_LAYER,
      STRIPE_LAYER,
      DEP_LAYER,
      DOT_LAYER,
      DEP_DOT_LAYER,
      ARC_LAYER,
      ANCHOR_LAYER,
      PRODUCER_LAYER,
    ]);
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
        state = readState(next, model);
        if (state.crop !== previous.crop) {
          (map.getSource(ARC_SRC) as GeoJSONSource | undefined)?.setData(buildArcs(model, state.crop));
          (map.getSource(NODE_SRC) as GeoJSONSource | undefined)?.setData(buildNodes(model, state.crop));
          if (map.getLayer(FILL_LAYER)) map.setPaintProperty(FILL_LAYER, 'fill-opacity', originOpacity(state.crop, faint));
          if (map.getLayer(DOT_LAYER)) map.setPaintProperty(DOT_LAYER, 'circle-opacity', originOpacity(state.crop, faint));
          if (map.getLayer(STRIPE_LAYER)) {
            map.setPaintProperty(STRIPE_LAYER, 'fill-pattern', stripePattern(model, state.crop));
          }
        }
        if (state.measure !== previous.measure) {
          if (map.getLayer(DEP_LAYER)) {
            map.setPaintProperty(DEP_LAYER, 'fill-color', dependenceColor(state.measure));
          }
          if (map.getLayer(DEP_DOT_LAYER)) {
            map.setPaintProperty(DEP_DOT_LAYER, 'circle-color', dependenceColor(state.measure));
          }
        }
        if (state.mode !== previous.mode) {
          for (const id of present(ORIGIN_LAYERS)) map.setLayoutProperty(id, 'visibility', show('origin'));
          for (const id of present(DEPENDENCE_LAYERS)) map.setLayoutProperty(id, 'visibility', show('dependence'));
        }
        // Keep an open inspector on the same country, region or pair, under the new controls.
        if (selection) onSelect(describe(selection));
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
