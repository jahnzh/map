import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type {
  ExpressionSpecification,
  FilterSpecification,
  Map as MapLibreMap,
  MapMouseEvent,
} from 'maplibre-gl';
import {
  dataUrl,
  defineView,
  fetchCachedJson,
  type ControlValues,
  type SelectedFeature,
} from '../../lib/view-types';

// ── Data file (public/data/eclipse-paths.geojson, written by pipelines/build_eclipse_paths.py) ──

type EclipseType = 'T' | 'A' | 'H';

interface PathProps {
  kind: 'path';
  id: string; // the date, yyyy-mm-dd
  date: string;
  year: number;
  type: EclipseType;
  typeCode: string; // the catalog's type with its second character, such as H3 or An
  cat: string;
  td: string; // Dynamical Time of greatest eclipse, hh:mm:ss
  dT: number; // ΔT in seconds
  saros: number;
  gamma: number;
  mag: number;
  geLat: number;
  geLng: number;
  sunAlt: number;
  widthKm?: number;
  durS?: number;
  interval: number; // seconds between rows of the path table
  sourceUrl: string;
  oneLimit?: boolean;
  lobes?: number;
  pole?: 'N' | 'S';
  beyondMap?: boolean;
}

/** One row of a path table: minutes after 00:00 UT, lng, lat, Moon/Sun diameter ratio, Sun altitude °, path width km, duration s. */
type TableRow = [number, number, number, number, number, number, number];

interface CentralProps {
  kind: 'central';
  id: string;
  year: number;
  type: EclipseType;
  rows: TableRow[];
  ge?: [number, number];
}

interface PathsFile {
  type: 'FeatureCollection';
  meta: {
    credit: string;
    catalogUrl: string;
    retrieved: string;
    catalog: Record<string, number>;
    drawn: Record<string, number>;
    noPathTable: { date: string; type: string; typeCode: string }[];
  };
  features: Feature<Geometry, PathProps | CentralProps>[];
}

// ── Constants ────────────────────────────────────────────────────────────────

const FIRST_YEAR = 2001;
const LAST_YEAR = 2100;
const WINDOW_YEARS = 25;
/** The year on the visitor's own clock when the page loads, kept inside the catalog's century. */
const CURRENT_YEAR = Math.min(LAST_YEAR, Math.max(FIRST_YEAR, new Date().getFullYear()));

const CREDIT =
  'Eclipse predictions courtesy of Fred Espenak, NASA/Goddard Space Flight Center, from eclipse.gsfc.nasa.gov';

const COLOR = {
  total: '#fbbf24',
  annular: '#38bdf8',
  hybrid: '#f472b6',
  mark: '#f8fafc',
  halo: '#0b1220',
};

const FILL_OPACITY = 0.36;
const PAST_OPACITY = 0.1;
const SELECTED_EXTRA_OPACITY = 0.3;

const TYPE_NAME: Record<EclipseType, string> = { T: 'Total', A: 'Annular', H: 'Hybrid' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Second character of the catalog's type column, worded as in its key (SEcat5/SEcatkey.html). */
const TYPE_MODIFIER: Record<string, string> = {
  m: 'middle eclipse of its Saros series',
  n: 'central eclipse with no northern limit',
  s: 'central eclipse with no southern limit',
  '2': 'hybrid path begins total and ends annular',
  '3': 'hybrid path begins annular and ends total',
  b: 'first eclipse of its Saros series',
  e: 'last eclipse of its Saros series',
};

const RIBBON_SRC = 'eclipse-paths-ribbons';
const CENTRAL_SRC = 'eclipse-paths-central';
const MARK_SRC = 'eclipse-paths-marks';

const PAST_FILL = 'eclipse-paths-past-fill';
const FILL = 'eclipse-paths-fill';
const SELECTED_FILL = 'eclipse-paths-selected-fill';
const CENTRAL_LINE = 'eclipse-paths-central-line';
const SELECTED_LINE = 'eclipse-paths-selected-line';
const TICK_DOT = 'eclipse-paths-tick-dot';
const GE_DOT = 'eclipse-paths-ge-dot';
const TICK_LABEL = 'eclipse-paths-tick-label';
const DATE_LABEL = 'eclipse-paths-date-label';

/** Top to bottom, for removal. */
const ALL_LAYERS = [
  DATE_LABEL,
  TICK_LABEL,
  GE_DOT,
  TICK_DOT,
  SELECTED_LINE,
  CENTRAL_LINE,
  SELECTED_FILL,
  FILL,
  PAST_FILL,
];
const ALL_SOURCES = [RIBBON_SRC, CENTRAL_SRC, MARK_SRC];
/** Layers that belong to the "central lines" toggle. */
const CENTRAL_LAYERS = [CENTRAL_LINE, SELECTED_LINE, TICK_DOT, GE_DOT, TICK_LABEL, DATE_LABEL];

const TYPE_COLOR: ExpressionSpecification = [
  'match',
  ['get', 'type'],
  'T',
  COLOR.total,
  'A',
  COLOR.annular,
  COLOR.hybrid,
];

// ── Model ────────────────────────────────────────────────────────────────────

interface Eclipse {
  props: PathProps;
  rows: TableRow[];
}

interface Model {
  eclipses: Map<string, Eclipse>;
  ribbons: FeatureCollection;
  centrals: FeatureCollection;
  marks: FeatureCollection;
}

const models = new WeakMap<PathsFile, Model>();

function formatDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function formatClock(minutes: number): string {
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatDuration(seconds: number): string {
  const whole = Math.floor(seconds / 60);
  const rest = Math.round((seconds - whole * 60) * 10) / 10;
  return whole > 0 ? `${whole} min ${rest} s` : `${rest} s`;
}

function formatLatLng(lat: number, lng: number): string {
  return `${Math.abs(lat)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng)}°${lng >= 0 ? 'E' : 'W'}`;
}

/**
 * Universal Time of greatest eclipse to the minute: the catalog's Dynamical Time minus its ΔT.
 * The path tables use a later ΔT and give a time a few seconds apart, so seconds are not shown.
 */
function greatestEclipseUt(props: PathProps): string {
  const [h, m, s] = props.td.split(':').map(Number);
  const seconds = (((h * 3600 + m * 60 + s - props.dT) % 86400) + 86400) % 86400;
  return formatClock(Math.round(seconds / 60) % 1440);
}

function getModel(file: PathsFile): Model {
  const cached = models.get(file);
  if (cached) return cached;

  const eclipses = new Map<string, Eclipse>();
  const ribbons: Feature[] = [];
  const centrals: Feature[] = [];
  const marks: Feature[] = [];

  for (const feature of file.features) {
    const p = feature.properties;
    if (p.kind === 'path') {
      eclipses.set(p.id, { props: p, rows: eclipses.get(p.id)?.rows ?? [] });
      ribbons.push({
        type: 'Feature',
        geometry: feature.geometry,
        properties: { id: p.id, year: p.year, type: p.type },
      });
      continue;
    }
    const known = eclipses.get(p.id);
    if (known) known.rows = p.rows;
    else eclipses.set(p.id, { props: undefined as unknown as PathProps, rows: p.rows });

    const shared = { id: p.id, year: p.year, type: p.type };
    centrals.push({
      type: 'Feature',
      geometry: feature.geometry,
      properties: { ...shared, label: formatDate(p.id) },
    });
    for (const row of p.rows) {
      // A mark every ten minutes of Universal Time. Web-map tiles end at 85°, so none beyond it.
      if (row[0] % 10 !== 0 || Math.abs(row[2]) > 85) continue;
      marks.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [row[1], row[2]] },
        properties: { ...shared, kind: 't', label: `${formatClock(row[0])} UT` },
      });
    }
    if (p.ge && Math.abs(p.ge[1]) <= 85) {
      marks.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: p.ge },
        properties: { ...shared, kind: 'g' },
      });
    }
  }
  for (const [id, eclipse] of eclipses) {
    if (!eclipse.props) eclipses.delete(id);
  }

  const model: Model = {
    eclipses,
    ribbons: { type: 'FeatureCollection', features: ribbons },
    centrals: { type: 'FeatureCollection', features: centrals },
    marks: { type: 'FeatureCollection', features: marks },
  };
  models.set(file, model);
  return model;
}

// ── Controls ─────────────────────────────────────────────────────────────────

interface ViewState {
  fromYear: number;
  toYear: number;
  type: 'all' | EclipseType;
  showPast: boolean;
  showCentral: boolean;
}

function windowEnd(fromYear: number): number {
  return Math.min(LAST_YEAR, fromYear + WINDOW_YEARS - 1);
}

function yearSpan(fromYear: number): string {
  const toYear = windowEnd(fromYear);
  return toYear === fromYear ? String(fromYear) : `${fromYear}–${toYear}`;
}

function readState(controls: ControlValues): ViewState {
  const raw = Math.round(Number(controls.fromYear ?? CURRENT_YEAR));
  const fromYear = Math.min(LAST_YEAR, Math.max(FIRST_YEAR, Number.isFinite(raw) ? raw : CURRENT_YEAR));
  const type = String(controls.type ?? 'all');
  return {
    fromYear,
    toYear: windowEnd(fromYear),
    type: type === 'T' || type === 'A' || type === 'H' ? type : 'all',
    showPast: Boolean(controls.showPast ?? true),
    showCentral: Boolean(controls.showCentral ?? true),
  };
}

function inWindow(s: ViewState, p: { year: number; type: EclipseType }): boolean {
  return p.year >= s.fromYear && p.year <= s.toYear && (s.type === 'all' || p.type === s.type);
}

function inPast(s: ViewState, p: { year: number; type: EclipseType }): boolean {
  return s.showPast && p.year < s.fromYear && (s.type === 'all' || p.type === s.type);
}

function typeClause(s: ViewState): ExpressionSpecification[] {
  return s.type === 'all' ? [] : [['==', ['get', 'type'], s.type]];
}

function windowFilter(s: ViewState, ...extra: ExpressionSpecification[]): FilterSpecification {
  return [
    'all',
    ['>=', ['get', 'year'], s.fromYear],
    ['<=', ['get', 'year'], s.toYear],
    ...typeClause(s),
    ...extra,
  ];
}

function pastFilter(s: ViewState): FilterSpecification {
  return ['all', ['<', ['get', 'year'], s.fromYear], ...typeClause(s)];
}

// ── Basemap helpers ──────────────────────────────────────────────────────────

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

/** The basemap's lowest label layer: ribbons go beneath it so place names stay readable. */
function firstLabelLayer(map: MapLibreMap): string | undefined {
  return map.getStyle()?.layers?.find((layer) => layer.type === 'symbol')?.id;
}

// ── Inspector ────────────────────────────────────────────────────────────────

function arcKm(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function typeText(p: PathProps): string {
  const modifier = TYPE_MODIFIER[p.typeCode.slice(1)];
  return modifier ? `${TYPE_NAME[p.type]} (catalog type ${p.typeCode}: ${modifier})` : TYPE_NAME[p.type];
}

function drawingNotes(p: PathProps): string[] {
  const notes: string[] = [];
  if (p.lobes) {
    notes.push(
      `The table's two limits cross where the path changes between annular and total, so the ribbon is ${p.lobes} lobes that meet in a point.`
    );
  }
  if (p.oneLimit) {
    notes.push(
      'A path with one limit: part of the shadow misses Earth throughout, and the table closes the path along the sunrise and sunset line.'
    );
  }
  if (p.pole) {
    notes.push(`The path surrounds the ${p.pole === 'N' ? 'North' : 'South'} Pole.`);
  }
  if (p.beyondMap) {
    notes.push('Beyond 85° latitude the ribbon is drawn as wedges that reach the pole, and the central line stops.');
  }
  return notes;
}

function describe(
  eclipse: Eclipse,
  click: [number, number] | null,
  others: PathProps[]
): SelectedFeature {
  const p = eclipse.props;
  const properties: Record<string, string | number> = {
    Type: typeText(p),
    'Greatest eclipse': `${greatestEclipseUt(p)} UT (catalog: ${p.td} Dynamical Time, ΔT ${p.dT} s) at ${formatLatLng(p.geLat, p.geLng)}`,
  };
  if (p.durS !== undefined) properties['Duration at greatest eclipse'] = formatDuration(p.durS);
  if (p.widthKm !== undefined) properties['Path width at greatest eclipse'] = `${p.widthKm.toLocaleString('en-US')} km`;
  properties['Sun altitude at greatest eclipse'] = `${p.sunAlt}°`;
  properties['Moon/Sun diameter ratio'] = p.mag;
  properties.Gamma = p.gamma;
  properties['Saros series'] = p.saros;
  properties['Catalog number'] = p.cat;

  if (click && eclipse.rows.length) {
    let best = eclipse.rows[0];
    let bestKm = Infinity;
    for (const row of eclipse.rows) {
      const km = arcKm(click, [row[1], row[2]]);
      if (km < bestKm) {
        bestKm = km;
        best = row;
      }
    }
    const phase = p.type === 'H' ? (best[3] < 1 ? ', annular' : ', total') : '';
    properties['Table row nearest your click'] =
      `${formatClock(best[0])} UT, ${Math.round(bestKm).toLocaleString('en-US')} km from the click`;
    properties['On the central line at that minute'] =
      `${formatDuration(best[6])}${phase} · Sun ${best[4]}° high · path ${best[5].toLocaleString('en-US')} km wide · diameter ratio ${best[3]}`;
  }
  properties['Path table'] =
    `${eclipse.rows.length} central-line rows, one every ${p.interval} s`;
  const notes = drawingNotes(p);
  if (notes.length) properties['How it is drawn'] = notes.join(' ');
  if (others.length) {
    properties['Also crossing this spot'] = others
      .map((o) => `${formatDate(o.date)} (${TYPE_NAME[o.type].toLowerCase()})`)
      .join(', ');
  }

  return {
    title: `${TYPE_NAME[p.type]} solar eclipse of ${formatDate(p.date)}`,
    subtitle:
      p.durS !== undefined
        ? `${formatDuration(p.durS)} at greatest eclipse · Saros ${p.saros}`
        : `Saros ${p.saros}`,
    properties,
    citation: CREDIT,
    url: p.sourceUrl,
  };
}

// ── View ─────────────────────────────────────────────────────────────────────

/** Controls of a bookmark that names one eclipse: its year starts the window and only its type is drawn. */
function single(year: number, type: EclipseType): ControlValues {
  return { fromYear: year, type, showPast: false, showCentral: true };
}

export default defineView({
  id: 'eclipse-paths',
  category: 'space',
  order: 39,
  title: 'A Century of Solar Eclipse Paths',
  shortTitle: 'Eclipse Paths',
  badge: '144 paths',
  subtitle:
    'Every strip of ground the Moon’s shadow darkens between 2001 and 2100: 67 total, 70 annular and 7 hybrid eclipses, each a ribbon with its central line and Universal Time. Slide the year to find when the shadow next crosses a place.',
  tags: ['eclipse', 'astronomy', 'sun', 'moon', 'nasa', 'time-series'],
  source: {
    label: CREDIT,
    url: 'https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [15, 28], zoom: 1.7, pitch: 0 },
  },
  controls: [
    {
      id: 'fromYear',
      type: 'range',
      label: `From year (${WINDOW_YEARS} years shown)`,
      min: FIRST_YEAR,
      max: LAST_YEAR,
      step: 1,
      defaultValue: CURRENT_YEAR,
      format: (v) => yearSpan(Math.round(v)),
    },
    {
      id: 'type',
      type: 'select',
      label: 'Eclipse type',
      options: [
        { value: 'all', label: 'All types' },
        { value: 'T', label: 'Total' },
        { value: 'A', label: 'Annular' },
        { value: 'H', label: 'Hybrid (annular and total)' },
      ],
      defaultValue: 'all',
    },
    {
      id: 'showPast',
      type: 'toggle',
      label: 'Paths before the from-year (faint)',
      defaultValue: true,
    },
    {
      id: 'showCentral',
      type: 'toggle',
      label: 'Central lines, times and dates',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Where the eclipse is total or annular',
    stops: [
      { color: COLOR.total, label: 'Total: the Moon covers the whole Sun' },
      { color: COLOR.annular, label: 'Annular: a ring of Sun stays around the Moon' },
      { color: COLOR.hybrid, label: 'Hybrid: annular along part of the path, total along the rest' },
      {
        color: `linear-gradient(90deg, ${COLOR.total}33, ${COLOR.annular}33)`,
        label: 'Faint ribbon: a path before the “from year”',
      },
      {
        color: `radial-gradient(circle, ${COLOR.mark} 0 2.4px, transparent 3px)`,
        label:
          'Line: centre of the path, with the date and Universal Time every 10 minutes. White dot: greatest eclipse.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Not drawn: 29 Apr 2014 (annular), 9 Apr 2043 (total) and 3 Oct 2043 (annular). The shadow’s axis misses Earth, so the catalog has no path table for them. The century’s 77 partial eclipses have no such path.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Edges join the table’s points, one every 1 or 2 minutes, along great circles. At the two ends of a path the points lie up to 1,370 km apart, so the outline there is approximate.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Web-map tiles end at 85° latitude. Beyond it a ribbon is drawn as wedges that reach the pole, and central lines stop.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'The predictions leave out the mountains and valleys on the Moon’s edge, which can move a limit by 1–3 km.',
      },
      { color: 'var(--fg-muted)', label: `${CREDIT}.` },
    ],
  },
  // Each bookmark names one eclipse and sets the controls that put its ribbon on the map.
  bookmarks: [
    {
      label: 'Luxor, Egypt — 2 Aug 2027',
      description:
        'Total for 6 min 23 s at greatest eclipse (26°N, 33°E). In 2001–2100 only 22 Jul 2009 was longer: 6 min 39 s, at 24°N, 144°E in the Pacific.',
      camera: { center: [33, 26], zoom: 3.6, pitch: 0 },
      controls: single(2027, 'T'),
    },
    {
      label: 'West of Iceland — 12 Aug 2026',
      description:
        'Total for 2 min 18 s at greatest eclipse (65°N, 25°W). The path then runs south-east across Spain; its southern limit ends at 37.7°N, 4.5°E in the western Mediterranean.',
      camera: { center: [-25, 65], zoom: 2.9, pitch: 0 },
      controls: single(2026, 'T'),
    },
    {
      label: 'Northern Mexico — 8 Apr 2024',
      description:
        'Total for 4 min 28 s at greatest eclipse, 18:17 UT (25°N, 104°W), on a path across Mexico, Texas, the Great Lakes and Newfoundland.',
      camera: { center: [-104, 25], zoom: 3.3, pitch: 0 },
      controls: single(2024, 'T'),
    },
    {
      label: 'North-west Australia — 22 Jul 2028',
      description:
        'Total for 5 min 10 s at greatest eclipse (16°S, 127°E). The path crosses Australia from the Kimberley to Sydney, then New Zealand’s South Island.',
      camera: { center: [127, -16], zoom: 3.2, pitch: 0 },
      controls: single(2028, 'T'),
    },
    {
      label: 'Indian Ocean — 15 Jan 2010',
      description:
        'Annular for 11 min 8 s at greatest eclipse (2°N, 69°E): the longest ring of the century.',
      camera: { center: [69, 2], zoom: 3.1, pitch: 0 },
      controls: single(2010, 'A'),
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading 144 eclipse paths…');
    const file = await fetchCachedJson<PathsFile>(dataUrl('eclipse-paths.geojson'));
    const model = getModel(file);
    let state = readState(controls);
    let selected: { id: string; click: [number, number] | null } | null = null;

    const removeAll = () => {
      for (const id of ALL_LAYERS) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      for (const id of ALL_SOURCES) {
        if (map.getSource(id)) map.removeSource(id);
      }
    };
    removeAll();

    map.addSource(RIBBON_SRC, { type: 'geojson', data: model.ribbons });
    map.addSource(CENTRAL_SRC, { type: 'geojson', data: model.centrals });
    map.addSource(MARK_SRC, { type: 'geojson', data: model.marks });

    const selectedClause = (): ExpressionSpecification => ['==', ['get', 'id'], selected?.id ?? ''];
    const centralVisibility = () => (state.showCentral ? 'visible' : 'none');
    const beneathLabels = firstLabelLayer(map);

    // Fills carry no outline: each ribbon that crosses the antimeridian is two polygons, and an outline
    // would rule a line across the ribbon where they meet.
    map.addLayer(
      {
        id: PAST_FILL,
        type: 'fill',
        source: RIBBON_SRC,
        filter: pastFilter(state),
        layout: { visibility: state.showPast ? 'visible' : 'none' },
        paint: { 'fill-color': TYPE_COLOR, 'fill-opacity': PAST_OPACITY, 'fill-antialias': false },
      },
      beneathLabels
    );
    map.addLayer(
      {
        id: FILL,
        type: 'fill',
        source: RIBBON_SRC,
        filter: windowFilter(state),
        paint: { 'fill-color': TYPE_COLOR, 'fill-opacity': FILL_OPACITY, 'fill-antialias': false },
      },
      beneathLabels
    );
    map.addLayer(
      {
        id: SELECTED_FILL,
        type: 'fill',
        source: RIBBON_SRC,
        filter: selectedClause(),
        paint: { 'fill-color': TYPE_COLOR, 'fill-opacity': SELECTED_EXTRA_OPACITY, 'fill-antialias': false },
      },
      beneathLabels
    );

    map.addLayer({
      id: CENTRAL_LINE,
      type: 'line',
      source: CENTRAL_SRC,
      filter: windowFilter(state),
      layout: { visibility: centralVisibility(), 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': TYPE_COLOR,
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.8, 5, 1.6],
        'line-opacity': 0.95,
      },
    });
    map.addLayer({
      id: SELECTED_LINE,
      type: 'line',
      source: CENTRAL_SRC,
      filter: selectedClause(),
      layout: { visibility: centralVisibility(), 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': COLOR.mark,
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.6, 5, 2.8],
      },
    });
    map.addLayer({
      id: TICK_DOT,
      type: 'circle',
      source: MARK_SRC,
      minzoom: 2.5,
      filter: windowFilter(state, ['==', ['get', 'kind'], 't']),
      layout: { visibility: centralVisibility() },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 2.5, 1.4, 6, 3],
        'circle-color': TYPE_COLOR,
        'circle-stroke-color': COLOR.halo,
        'circle-stroke-width': 0.8,
      },
    });
    map.addLayer({
      id: GE_DOT,
      type: 'circle',
      source: MARK_SRC,
      filter: windowFilter(state, ['==', ['get', 'kind'], 'g']),
      layout: { visibility: centralVisibility() },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 2.2, 5, 4.5],
        'circle-color': COLOR.mark,
        'circle-stroke-color': TYPE_COLOR,
        'circle-stroke-width': 1.6,
      },
    });

    // Raster basemaps carry no glyphs, and a text layer without them is a style error.
    const font = basemapFont(map);
    if (font) {
      map.addLayer({
        id: TICK_LABEL,
        type: 'symbol',
        source: MARK_SRC,
        minzoom: 3.6,
        filter: windowFilter(state, ['==', ['get', 'kind'], 't']),
        layout: {
          visibility: centralVisibility(),
          'text-field': ['get', 'label'],
          'text-font': font,
          'text-size': 10.5,
          'text-offset': [0, 0.8],
          'text-anchor': 'top',
        },
        paint: {
          'text-color': COLOR.mark,
          'text-halo-color': COLOR.halo,
          'text-halo-width': 1.3,
        },
      });
      map.addLayer({
        id: DATE_LABEL,
        type: 'symbol',
        source: CENTRAL_SRC,
        filter: windowFilter(state),
        layout: {
          visibility: centralVisibility(),
          'symbol-placement': 'line',
          'symbol-spacing': 320,
          'text-field': ['get', 'label'],
          'text-font': font,
          'text-size': ['interpolate', ['linear'], ['zoom'], 1, 10, 5, 13],
          'text-offset': [0, -0.75],
          'text-keep-upright': true,
          'text-max-angle': 40,
        },
        paint: {
          'text-color': TYPE_COLOR,
          'text-halo-color': COLOR.halo,
          'text-halo-width': 1.5,
        },
      });
    }

    const isShown = (p: PathProps) => inWindow(state, p) || inPast(state, p);

    const applySelection = () => {
      const clause = selectedClause();
      if (map.getLayer(SELECTED_FILL)) map.setFilter(SELECTED_FILL, clause);
      if (map.getLayer(SELECTED_LINE)) map.setFilter(SELECTED_LINE, clause);
    };

    const clearSelection = () => {
      if (!selected) return;
      selected = null;
      applySelection();
      onSelect(null);
    };

    const reportStatus = () => {
      const count: Record<EclipseType, number> = { T: 0, A: 0, H: 0 };
      let earlier = 0;
      for (const { props } of model.eclipses.values()) {
        if (inWindow(state, props)) count[props.type]++;
        else if (inPast(state, props)) earlier++;
      }
      const parts = (['T', 'A', 'H'] as const)
        .filter((t) => count[t] > 0)
        .map((t) => `${count[t]} ${TYPE_NAME[t].toLowerCase()}`);
      const shown = count.T + count.A + count.H;
      const head =
        shown > 0
          ? `${shown} ${shown === 1 ? 'path' : 'paths'} in ${yearSpan(state.fromYear)}: ${parts.join(', ')}`
          : `No ${state.type === 'all' ? '' : `${TYPE_NAME[state.type].toLowerCase()} `}paths in ${yearSpan(state.fromYear)}`;
      const tail = earlier > 0 ? ` · ${earlier} earlier, faint` : '';
      onStatus(`${head}${tail} · click a ribbon`);
    };
    reportStatus();

    const onClick = (e: MapMouseEvent) => {
      // A click in the space around the globe resolves to the horizon, where a query would pick up
      // whatever sits on the limb. Such a point does not project back to where the pointer is.
      const back = map.project(e.lngLat);
      if (Math.hypot(back.x - e.point.x, back.y - e.point.y) > 2) return clearSelection();

      const layers = [FILL, PAST_FILL].filter((id) => map.getLayer(id));
      const hits = new Map<string, PathProps>();
      for (const feature of map.queryRenderedFeatures(e.point, { layers })) {
        const eclipse = model.eclipses.get(String(feature.properties?.id));
        if (eclipse && isShown(eclipse.props)) hits.set(eclipse.props.id, eclipse.props);
      }
      if (hits.size === 0) return clearSelection();

      // Under the pointer, a path of the chosen years comes before a faint earlier one, and the soonest first.
      const ordered = [...hits.values()].sort(
        (a, b) =>
          Number(inPast(state, a)) - Number(inPast(state, b)) || a.date.localeCompare(b.date)
      );
      const first = model.eclipses.get(ordered[0].id);
      if (!first) return;
      selected = { id: first.props.id, click: [e.lngLat.lng, e.lngLat.lat] };
      applySelection();
      onSelect(describe(first, selected.click, ordered.slice(1)));
    };

    const hoverLayers = [FILL, PAST_FILL];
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
        state = readState(next);
        if (map.getLayer(PAST_FILL)) {
          map.setFilter(PAST_FILL, pastFilter(state));
          map.setLayoutProperty(PAST_FILL, 'visibility', state.showPast ? 'visible' : 'none');
        }
        if (map.getLayer(FILL)) map.setFilter(FILL, windowFilter(state));
        if (map.getLayer(CENTRAL_LINE)) map.setFilter(CENTRAL_LINE, windowFilter(state));
        if (map.getLayer(DATE_LABEL)) map.setFilter(DATE_LABEL, windowFilter(state));
        for (const [id, kind] of [
          [TICK_DOT, 't'],
          [TICK_LABEL, 't'],
          [GE_DOT, 'g'],
        ] as const) {
          if (map.getLayer(id)) map.setFilter(id, windowFilter(state, ['==', ['get', 'kind'], kind]));
        }
        for (const id of CENTRAL_LAYERS) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', centralVisibility());
        }
        // An eclipse the controls no longer draw cannot stay selected.
        const eclipse = selected ? model.eclipses.get(selected.id) : undefined;
        if (selected && (!eclipse || !isShown(eclipse.props))) clearSelection();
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
