import type { Feature, FeatureCollection, LineString, MultiPolygon, Point } from 'geojson';
import type {
  ExpressionSpecification,
  FilterSpecification,
  MapMouseEvent,
  PointLike,
} from 'maplibre-gl';
import {
  dataUrl,
  defineView,
  fetchCachedJson,
  type ControlValues,
  type SelectedFeature,
} from '../../lib/view-types';

// Every file below is written by pipelines/build_ski_atlas.py from the OpenSkiData bulk downloads.
// Nothing here requests tiles.openskimap.org: the operator does not permit direct use of its tiles.

const AREAS_SRC = 'ski-atlas-areas-src';
const OUTLINES_SRC = 'ski-atlas-outlines-src';
const RUNS_SRC = 'ski-atlas-runs-src';
const LIFTS_SRC = 'ski-atlas-lifts-src';

const AREA_HALO = 'ski-atlas-area-halo';
const AREA_DOTS = 'ski-atlas-area-dots';
const OUTLINE_FILL = 'ski-atlas-outline-fill';
const OUTLINE_CASING = 'ski-atlas-outline-casing';
const OUTLINE_LINE = 'ski-atlas-outline-line';
const RUN_CASING = 'ski-atlas-run-casing';
const RUN_LINE = 'ski-atlas-run-line';
const LIFT_CASING = 'ski-atlas-lift-casing';
const LIFT_LINE = 'ski-atlas-lift-line';

const AREA_LAYERS = [AREA_HALO, AREA_DOTS];
const OUTLINE_LAYERS = [OUTLINE_FILL, OUTLINE_CASING, OUTLINE_LINE];
const LINE_LAYERS = [RUN_CASING, RUN_LINE, LIFT_CASING, LIFT_LINE];
const DETAIL_LAYERS = [...OUTLINE_LAYERS, ...LINE_LAYERS];
const CLICKABLE_DETAIL = [OUTLINE_FILL, RUN_LINE, LIFT_LINE];

/** The credit openskidata.org asks for wherever the data is shown, word for word. */
const ATTRIBUTION =
  "Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn";

/** Detail files are fetched the first time the camera gets this close; their layers start at zoom 8 and 9. */
const DETAIL_LOAD_ZOOM = 7;
const OUTLINE_MIN_ZOOM = 8;
const RUN_MIN_ZOOM = 9;

const COLOR = {
  downhill: '#38bdf8',
  nordic: '#a3e635',
  both: '#fbbf24',
  none: '#d4a373',
  closed: '#94a3b8',
  planned: '#c084fc',
  boundary: '#f472b6',
};

/** Run and lift colours exactly as OpenSkiData defines them (openskidata-format, Run.ts and Lift.ts). */
const RUN_COLOR: Record<string, string> = {
  green: 'hsl(125, 100%, 33%)',
  blue: 'hsl(208, 100%, 33%)',
  red: 'hsl(359, 94%, 53%)',
  black: 'hsl(0, 0%, 0%)',
  orange: 'hsl(34, 100%, 50%)',
  grey: 'hsl(0, 0%, 35%)',
};
const LIFT_COLOR = 'hsl(0, 82%, 42%)';

const CLOSED_STATUSES = ['abandoned', 'disused'];
const PLANNED_STATUSES = ['proposed', 'never_opened', 'planned', 'construction'];
const NOT_OPERATING = [...CLOSED_STATUSES, ...PLANNED_STATUSES];

const STATUS_LABEL: Record<string, string> = {
  operating: 'Operating',
  abandoned: 'Abandoned',
  disused: 'Disused',
  proposed: 'Proposed',
  never_opened: 'Never opened',
};
const ACTIVITY_LABEL: Record<string, string> = {
  downhill: 'Downhill',
  nordic: 'Nordic (cross-country)',
  'downhill+nordic': 'Downhill and nordic',
};
const LIFT_LABEL: Record<string, string> = {
  cable_car: 'cable car',
  gondola: 'gondola',
  chair_lift: 'chairlift',
  mixed_lift: 'mixed lift',
  drag_lift: 'drag lift',
  't-bar': 'T-bar',
  'j-bar': 'J-bar',
  platter: 'platter',
  rope_tow: 'rope tow',
  magic_carpet: 'magic carpet',
  funicular: 'funicular',
  railway: 'railway',
};

// ---------------------------------------------------------------------------
// File formats (see the field notes inside each file)
// ---------------------------------------------------------------------------

type Cell = string | number | null;

interface AreasFile {
  build: string;
  counts: { areas: number; outlines: number; bundledRuns: number };
  fields: string[];
  statuses: string[];
  activities: string[];
  places: [string | null, string | null][];
  rows: Cell[][];
}

interface OutlinesFile {
  build: string;
  scale: number;
  outlines: [number, number[][][]][];
}

type RunRow = [number[], string | 0, number | null, number, number[]];
type LiftRow = [number[], string | 0, number | null, number[]];

interface RunsFile {
  build: string;
  scale: number;
  difficulties: string[];
  colors: string[];
  liftTypes: string[];
  runs: RunRow[];
  lifts: LiftRow[];
}

interface AreaRecord {
  lng: number;
  lat: number;
  name?: string;
  status?: string;
  activities?: string;
  country?: string;
  region?: string;
  locality?: string;
  minElev?: number;
  maxElev?: number;
  vertical?: number;
  downhillKm?: number;
  downhillRuns?: number;
  nordicKm?: number;
  nordicRuns?: number;
  liftTypes?: string;
  website?: string;
  id?: string;
  osm?: string;
  skimap?: string;
  wikidata?: string;
  outline: boolean;
  runs: boolean;
}

interface PreparedAreas {
  records: AreaRecord[];
  points: FeatureCollection<Point>;
}

interface PreparedLines {
  runs: FeatureCollection<LineString>;
  lifts: FeatureCollection<LineString>;
}

interface Settings {
  activity: string;
  showAbandoned: boolean;
  minVertical: number;
  showDetail: boolean;
}

function readSettings(c: ControlValues): Settings {
  return {
    activity: String(c.activity ?? 'all'),
    showAbandoned: Boolean(c.showAbandoned ?? true),
    minVertical: Number(c.minVertical ?? 0),
    showDetail: Boolean(c.showDetail ?? true),
  };
}

// ---------------------------------------------------------------------------
// Decoding (memoised per fetched file, so a basemap switch does not redo it)
// ---------------------------------------------------------------------------

const prepared = new WeakMap<object, unknown>();

function memo<K extends object, V>(key: K, build: () => V): V {
  if (!prepared.has(key)) prepared.set(key, build());
  return prepared.get(key) as V;
}

function prepareAreas(file: AreasFile): PreparedAreas {
  return memo(file, () => {
    const at = (name: string) => file.fields.indexOf(name);
    const col = {
      lng: at('lng'), lat: at('lat'), place: at('place'), activities: at('activities'), status: at('status'),
      minElev: at('minElev'), maxElev: at('maxElev'), name: at('name'), id: at('id'), website: at('website'),
      nordicKm: at('nordicKm'), nordicRuns: at('nordicRuns'), skimap: at('skimap'), liftTypes: at('liftTypes'),
      downhillKm: at('downhillKm'), downhillRuns: at('downhillRuns'), osm: at('osm'), locality: at('locality'),
      outline: at('outline'), wikidata: at('wikidata'), runs: at('runs'),
    };
    const str = (row: Cell[], i: number) => (typeof row[i] === 'string' ? (row[i] as string) : undefined);
    const num = (row: Cell[], i: number) => (typeof row[i] === 'number' ? (row[i] as number) : undefined);

    const records: AreaRecord[] = [];
    const features: Feature<Point>[] = [];
    file.rows.forEach((row, i) => {
      const place = num(row, col.place);
      const statusIdx = num(row, col.status);
      const activityIdx = num(row, col.activities);
      const minElev = num(row, col.minElev);
      const maxElev = num(row, col.maxElev);
      const rec: AreaRecord = {
        lng: Number(row[col.lng]),
        lat: Number(row[col.lat]),
        name: str(row, col.name),
        status: statusIdx === undefined ? undefined : file.statuses[statusIdx],
        activities: activityIdx === undefined ? undefined : file.activities[activityIdx],
        country: place === undefined ? undefined : file.places[place]?.[0] ?? undefined,
        region: place === undefined ? undefined : file.places[place]?.[1] ?? undefined,
        locality: str(row, col.locality),
        minElev,
        maxElev,
        vertical: minElev !== undefined && maxElev !== undefined ? maxElev - minElev : undefined,
        downhillKm: num(row, col.downhillKm),
        downhillRuns: num(row, col.downhillRuns),
        nordicKm: num(row, col.nordicKm),
        nordicRuns: num(row, col.nordicRuns),
        liftTypes: str(row, col.liftTypes),
        website: str(row, col.website),
        id: str(row, col.id),
        osm: str(row, col.osm),
        skimap: str(row, col.skimap),
        wikidata: str(row, col.wikidata),
        outline: row[col.outline] === 1,
        runs: row[col.runs] === 1,
      };
      records.push(rec);
      // The map only needs what it styles and filters by; the inspector reads the record through `i`.
      const props: Record<string, string | number> = { i, km: rec.downhillKm ?? 0 };
      if (rec.status) props.status = rec.status;
      if (rec.activities) props.activities = rec.activities;
      if (rec.vertical !== undefined) props.vertical = rec.vertical;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [rec.lng, rec.lat] },
        properties: props,
      });
    });
    return { records, points: { type: 'FeatureCollection', features } };
  });
}

function decodeLine(deltas: number[], scale: number): [number, number][] {
  const out: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (let k = 0; k + 1 < deltas.length; k += 2) {
    x += deltas[k];
    y += deltas[k + 1];
    out.push([x / scale, y / scale]);
  }
  return out;
}

function prepareOutlines(file: OutlinesFile, areas: PreparedAreas): FeatureCollection<MultiPolygon> {
  return memo(file, () => {
    const features: Feature<MultiPolygon>[] = [];
    for (const [i, polygons] of file.outlines) {
      const rec = areas.records[i];
      if (!rec) continue;
      const props: Record<string, string | number> = { i };
      if (rec.status) props.status = rec.status;
      if (rec.activities) props.activities = rec.activities;
      if (rec.vertical !== undefined) props.vertical = rec.vertical;
      features.push({
        type: 'Feature',
        geometry: {
          type: 'MultiPolygon',
          coordinates: polygons.map((rings) => rings.map((ring) => decodeLine(ring, file.scale))),
        },
        properties: props,
      });
    }
    return { type: 'FeatureCollection', features };
  });
}

/**
 * A run or lift can belong to several areas (a resort and the linked domain around it), so it is
 * filtered by its best area: shown when any of them could pass the area filter on that criterion.
 */
function lineFilterProps(areaIdxs: number[], areas: PreparedAreas): Record<string, number> {
  let vMax = -1;
  let op = 0;
  let nd = 0;
  for (const i of areaIdxs) {
    const rec = areas.records[i];
    if (!rec) continue;
    if (rec.vertical !== undefined && rec.vertical > vMax) vMax = rec.vertical;
    if (!NOT_OPERATING.includes(rec.status ?? '')) op = 1;
    if (rec.activities?.includes('nordic')) nd = 1;
  }
  return { vMax, op, nd };
}

function prepareLines(file: RunsFile, areas: PreparedAreas): PreparedLines {
  return memo(file, () => {
    const runs: Feature<LineString>[] = file.runs.map((run, k) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: decodeLine(run[4], file.scale) },
      properties: { k, color: file.colors[run[3]] ?? 'grey', ...lineFilterProps(run[0], areas) },
    }));
    const lifts: Feature<LineString>[] = file.lifts.map((lift, k) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: decodeLine(lift[3], file.scale) },
      properties: { k, ...lineFilterProps(lift[0], areas) },
    }));
    return {
      runs: { type: 'FeatureCollection', features: runs },
      lifts: { type: 'FeatureCollection', features: lifts },
    };
  });
}

// ---------------------------------------------------------------------------
// Filters and paint
// ---------------------------------------------------------------------------

const STATUS_EXPR: ExpressionSpecification = ['coalesce', ['get', 'status'], ''];
const ACTIVITY_EXPR: ExpressionSpecification = ['coalesce', ['get', 'activities'], ''];

/** Areas and their outlines share this filter. */
function areaFilter(s: Settings): FilterSpecification {
  const clauses: ExpressionSpecification[] = [];
  if (s.activity === 'downhill') clauses.push(['in', ACTIVITY_EXPR, ['literal', ['downhill', 'downhill+nordic']]]);
  if (s.activity === 'nordic') clauses.push(['in', ACTIVITY_EXPR, ['literal', ['nordic', 'downhill+nordic']]]);
  if (!s.showAbandoned) clauses.push(['!', ['in', STATUS_EXPR, ['literal', NOT_OPERATING]]]);
  if (s.minVertical > 0) clauses.push(['>=', ['coalesce', ['get', 'vertical'], -1], s.minVertical]);
  return ['all', ...clauses] as FilterSpecification;
}

function areaPasses(rec: AreaRecord, s: Settings): boolean {
  const activities = rec.activities ?? '';
  if (s.activity === 'downhill' && !activities.includes('downhill')) return false;
  if (s.activity === 'nordic' && !activities.includes('nordic')) return false;
  if (!s.showAbandoned && NOT_OPERATING.includes(rec.status ?? '')) return false;
  if (s.minVertical > 0 && (rec.vertical ?? -1) < s.minVertical) return false;
  return true;
}

function lineFilter(s: Settings): FilterSpecification {
  const clauses: ExpressionSpecification[] = [];
  if (s.activity === 'nordic') clauses.push(['==', ['get', 'nd'], 1]);
  if (!s.showAbandoned) clauses.push(['==', ['get', 'op'], 1]);
  if (s.minVertical > 0) clauses.push(['>=', ['get', 'vMax'], s.minVertical]);
  return ['all', ...clauses] as FilterSpecification;
}

const AREA_COLOR_EXPR: ExpressionSpecification = [
  'case',
  ['in', STATUS_EXPR, ['literal', CLOSED_STATUSES]], COLOR.closed,
  ['in', STATUS_EXPR, ['literal', PLANNED_STATUSES]], COLOR.planned,
  ['match', ACTIVITY_EXPR, 'downhill', COLOR.downhill, 'nordic', COLOR.nordic, 'downhill+nordic', COLOR.both, COLOR.none],
];

/** Radius grows with the square root of the downhill run length (0 to about 1,100 km). */
function radiusByLength(small: number, large: number): ExpressionSpecification {
  return ['interpolate', ['linear'], ['sqrt', ['get', 'km']], 0, small, 34, large];
}

const RUN_COLOR_EXPR: ExpressionSpecification = [
  'match',
  ['get', 'color'],
  'green', RUN_COLOR.green,
  'blue', RUN_COLOR.blue,
  'red', RUN_COLOR.red,
  'black', RUN_COLOR.black,
  'orange', RUN_COLOR.orange,
  RUN_COLOR.grey,
];

// ---------------------------------------------------------------------------
// Inspector
// ---------------------------------------------------------------------------

function nice(value: string): string {
  const text = value.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function km(value: number): string {
  return `${value.toLocaleString(undefined, { maximumFractionDigits: value < 1 ? 2 : 1 })} km`;
}

function openSkiMapUrl(lng: number, lat: number, zoom: number, id?: string): string {
  // openskimap.org/?about: "To link to a specific feature, include both the obj query parameter and the
  // location hash. Feature IDs may change over time — the location hash ensures the map still shows the right area."
  const query = id ? `?obj=${encodeURIComponent(id)}` : '';
  return `https://openskimap.org/${query}#${zoom}/${lat.toFixed(4)}/${lng.toFixed(4)}`;
}

function describeArea(rec: AreaRecord): SelectedFeature {
  const activity = rec.activities ? ACTIVITY_LABEL[rec.activities] ?? nice(rec.activities) : undefined;
  const status = rec.status ? STATUS_LABEL[rec.status] ?? nice(rec.status) : undefined;
  const props: Record<string, string | number> = {};
  if (status) props['Status'] = status;
  if (activity) props['Activities'] = activity;
  if (rec.country) props['Country'] = rec.country;
  if (rec.region) props['Region'] = rec.region;
  if (rec.locality) props['Locality'] = rec.locality;
  if (rec.minElev !== undefined && rec.maxElev !== undefined) {
    props['Elevation'] = `${rec.minElev.toLocaleString()} – ${rec.maxElev.toLocaleString()} m`;
    props['Vertical Drop'] = `${(rec.maxElev - rec.minElev).toLocaleString()} m`;
  }
  if (rec.downhillKm !== undefined) {
    props['Downhill Runs'] = `${(rec.downhillRuns ?? 0).toLocaleString()} mapped · ${km(rec.downhillKm)}`;
  }
  if (rec.nordicKm !== undefined) {
    props['Nordic Trails'] = `${(rec.nordicRuns ?? 0).toLocaleString()} mapped · ${km(rec.nordicKm)}`;
  }
  let liftTotal = 0;
  if (rec.liftTypes) {
    const parts = rec.liftTypes.split(',').map((entry) => {
      const [type, count] = entry.split(':');
      return { label: LIFT_LABEL[type] ?? nice(type).toLowerCase(), count: Number(count) };
    });
    liftTotal = parts.reduce((sum, part) => sum + part.count, 0);
    props['Lifts'] = `${liftTotal} (${parts.map((part) => `${part.count} ${part.label}`).join(', ')})`;
  }
  // Say what the map draws for this area and what it leaves in the source, so an area without
  // lines is never read as an area without runs.
  const drawn = ['point'];
  if (rec.outline) drawn.push('boundary');
  if (rec.runs) drawn.push('every downhill run and lift');
  props['Drawn Here'] = nice(drawn.join(', '));
  const left: string[] = [];
  if (!rec.runs && (rec.downhillKm ?? 0) > 0) left.push(`${km(rec.downhillKm ?? 0)} of downhill runs`);
  if ((rec.nordicKm ?? 0) > 0) left.push(`${km(rec.nordicKm ?? 0)} of nordic trails`);
  if (!rec.runs && liftTotal > 0) left.push(`${liftTotal} ${liftTotal === 1 ? 'lift' : 'lifts'}`);
  if (left.length) props['Not Drawn Here'] = `${nice(left.join(', '))} (in the source only)`;
  if (rec.osm) props['OpenStreetMap'] = rec.osm;
  if (rec.skimap) props['Skimap.org ID'] = rec.skimap;
  if (rec.wikidata) props['Wikidata'] = rec.wikidata;

  const linkable = rec.website && /^https?:\/\//.test(rec.website);
  if (rec.website && !linkable) props['Website (as given)'] = rec.website;
  const place = [rec.locality, rec.region, rec.country].filter(Boolean)[0];
  return {
    title: rec.name ?? 'Unnamed ski area',
    subtitle: [activity, status, place].filter(Boolean).join(' · ') || undefined,
    properties: props,
    citation: ATTRIBUTION,
    url: linkable ? rec.website : rec.id ? openSkiMapUrl(rec.lng, rec.lat, 13, rec.id) : undefined,
  };
}

function areaNames(idxs: number[], areas: PreparedAreas): string {
  const names = idxs.map((i) => areas.records[i]?.name).filter((n): n is string => Boolean(n));
  return names.length > 3 ? `${names.slice(0, 3).join('; ')} +${names.length - 3} more` : names.join('; ');
}

function describeRun(run: RunRow, file: RunsFile, areas: PreparedAreas, lng: number, lat: number): SelectedFeature {
  const difficulty = run[2] === null ? undefined : file.difficulties[run[2]];
  const color = file.colors[run[3]] ?? 'grey';
  const props: Record<string, string | number> = {};
  if (difficulty) props['Difficulty'] = nice(difficulty);
  props['Trail Colour'] = difficulty ? nice(color) : 'Grey (no difficulty given)';
  const names = areaNames(run[0], areas);
  if (names) props['Ski Area'] = names;
  return {
    title: run[1] === 0 ? 'Unnamed run' : run[1],
    subtitle: `Downhill run${difficulty ? ` · ${nice(difficulty)}` : ''}`,
    properties: props,
    citation: ATTRIBUTION,
    url: openSkiMapUrl(lng, lat, 15),
  };
}

function describeLift(lift: LiftRow, file: RunsFile, areas: PreparedAreas, lng: number, lat: number): SelectedFeature {
  const type = lift[2] === null ? undefined : file.liftTypes[lift[2]];
  const label = type ? nice(LIFT_LABEL[type] ?? type) : undefined;
  const props: Record<string, string | number> = {};
  if (label) props['Lift Type'] = label;
  props['Status'] = 'Operating';
  const names = areaNames(lift[0], areas);
  if (names) props['Ski Area'] = names;
  return {
    title: lift[1] === 0 ? 'Unnamed lift' : lift[1],
    subtitle: label ? `Lift · ${label}` : 'Lift',
    properties: props,
    citation: ATTRIBUTION,
    url: openSkiMapUrl(lng, lat, 15),
  };
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export default defineView({
  id: 'ski-atlas',
  category: 'outdoors',
  order: 43,
  title: 'Ski Atlas: Every Ski Area on Earth',
  shortTitle: 'Ski Atlas',
  badge: 'OpenSkiData',
  subtitle:
    '12,462 ski areas, and not where you expect: cross-country puts Norway second only to the United States, and lifts turn in Lesotho, Iran and North Korea. Zoom in for the runs and lifts of 255 areas on 3D terrain.',
  tags: ['ski', 'skiing', 'snow', 'winter', 'resorts', 'pistes', 'lifts', 'nordic', 'cross-country', 'mountains', 'terrain', '3d', 'outdoors'],
  source: {
    label: 'OpenSkiData / OpenSkiMap.org (ODbL)',
    url: 'https://openskidata.org',
  },
  stage: {
    basemap: 'satellite',
    projection: 'globe',
    terrain: true,
    camera: { center: [12, 50], zoom: 2.6, pitch: 0 },
  },
  controls: [
    {
      id: 'activity',
      type: 'select',
      label: 'Activity',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All ski areas' },
        { value: 'downhill', label: 'Downhill' },
        { value: 'nordic', label: 'Nordic (cross-country)' },
      ],
    },
    {
      id: 'showAbandoned',
      type: 'toggle',
      label: 'Abandoned, Disused & Never-Built Areas',
      defaultValue: true,
    },
    {
      id: 'minVertical',
      type: 'range',
      label: 'Min Vertical Drop (m)',
      min: 0,
      max: 2000,
      step: 100,
      defaultValue: 0,
      format: (v) => (v === 0 ? 'Any' : `≥ ${v.toLocaleString()} m`),
    },
    {
      id: 'showDetail',
      type: 'toggle',
      label: 'Boundaries, Runs & Lifts When Zoomed In',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Ski Areas, Sized by Downhill Run Length',
    stops: [
      { color: COLOR.downhill, label: 'Downhill' },
      { color: COLOR.nordic, label: 'Nordic' },
      { color: COLOR.both, label: 'Both' },
      { color: COLOR.none, label: 'No activity given' },
      { color: COLOR.closed, label: 'Abandoned, disused' },
      { color: COLOR.planned, label: 'Proposed, never opened' },
      { color: RUN_COLOR.green, label: 'Green run' },
      { color: RUN_COLOR.blue, label: 'Blue run' },
      { color: RUN_COLOR.red, label: 'Red run' },
      { color: RUN_COLOR.black, label: 'Black run' },
      { color: RUN_COLOR.orange, label: 'Freeride' },
      { color: RUN_COLOR.grey, label: 'Ungraded' },
      { color: LIFT_COLOR, label: 'Lift (red dashes)' },
      { color: COLOR.boundary, label: 'Area boundary' },
      {
        color: 'transparent',
        label:
          'Boundaries: 3,339 areas. Runs and lifts: only 255 of 12,462 areas (those within 25 km of a bookmark, then the largest by downhill run length, to fill 3 MB). No lines does not mean no runs.',
      },
      { color: 'transparent', label: ATTRIBUTION },
    ],
  },
  bookmarks: [
    {
      label: 'AfriSki, Lesotho',
      description: 'One run and two T-bars topping out at 3,223 m: the only ski area in Lesotho',
      camera: { center: [28.723, -28.82], zoom: 13.4, pitch: 55, bearing: -20 },
    },
    {
      label: 'Oukaïmeden, Morocco',
      description: 'High Atlas runs reaching 3,241 m, one of three ski areas in Morocco',
      camera: { center: [-7.86, 31.19], zoom: 12.6, pitch: 58, bearing: 150 },
    },
    {
      label: 'Tochal & Dizin, Iran',
      description: 'Tochal climbs to 3,847 m above Tehran; Dizin, 16 km north, to 3,620 m',
      camera: { center: [51.435, 35.955], zoom: 10.7, pitch: 55, bearing: 0 },
    },
    {
      label: 'Masikryong, North Korea',
      description: 'One of four operating downhill areas the source records in North Korea',
      camera: { center: [127.251, 39.062], zoom: 12.4, pitch: 55, bearing: 30 },
    },
    {
      label: 'Gulmarg, Kashmir',
      description: 'Gondola-served slopes to 3,941 m, the third-highest operating downhill area in the data',
      camera: { center: [74.36, 34.03], zoom: 12.0, pitch: 58, bearing: -150 },
    },
    {
      label: 'Oslo, Norway',
      description: 'The density of cross-country areas that puts Norway second in the world',
      camera: { center: [10.7, 60.0], zoom: 8.2, pitch: 25, bearing: 0 },
    },
    {
      label: 'Kiwi Ski Hill, Ross Island',
      description: 'The southernmost ski area on record, at 77.8°S beside Scott Base in Antarctica',
      camera: { center: [166.825, -77.821], zoom: 8.6, pitch: 40, bearing: 0 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading every ski area on Earth…');
    const file = await fetchCachedJson<AreasFile>(dataUrl('ski-areas.json'));
    if (!map.getStyle()) {
      return { cleanup() {} };
    }
    const areas = prepareAreas(file);

    let settings = readSettings(controls);
    let disposed = false;
    let detail: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
    let outlinesShown = false;
    let lines: RunsFile | null = null;

    map.addSource(AREAS_SRC, { type: 'geojson', data: areas.points, attribution: ATTRIBUTION });

    map.addLayer({
      id: AREA_HALO,
      type: 'circle',
      source: AREAS_SRC,
      filter: areaFilter(settings),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, radiusByLength(2.2, 12), 6, radiusByLength(4.5, 22), 12, radiusByLength(9, 34)],
        'circle-color': AREA_COLOR_EXPR,
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.16, 8, 0.24, 12, 0.14],
        'circle-blur': 0.7,
      },
    });

    map.addLayer({
      id: AREA_DOTS,
      type: 'circle',
      source: AREAS_SRC,
      filter: areaFilter(settings),
      layout: {
        // Largest areas on top; abandoned and proposed ones underneath the operating ones.
        'circle-sort-key': ['case', ['in', STATUS_EXPR, ['literal', NOT_OPERATING]], -1, ['get', 'km']],
      },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, radiusByLength(1.3, 6.5), 6, radiusByLength(2.6, 12), 12, radiusByLength(5, 19)],
        'circle-color': AREA_COLOR_EXPR,
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.9, 10, 0.92, 13, 0.7],
        'circle-stroke-color': 'rgba(15, 23, 42, 0.85)',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 1, 0.4, 6, 0.8, 12, 1.3],
      },
    });

    const report = () => {
      const shown = areas.records.reduce((n, rec) => n + (areaPasses(rec, settings) ? 1 : 0), 0);
      const total = file.counts.areas.toLocaleString();
      const head = shown === file.counts.areas ? `${total} ski areas` : `${shown.toLocaleString()} of ${total} ski areas`;
      let tail = 'zoom in for boundaries, runs and lifts';
      if (!settings.showDetail) tail = 'zoomed-in detail off';
      else if (detail === 'loading') tail = 'loading boundaries, runs and lifts…';
      else if (detail === 'failed') tail = 'boundaries, runs and lifts could not be loaded; areas are shown as points';
      else if (detail === 'ready') {
        const parts: string[] = [];
        if (outlinesShown) parts.push(`boundaries for ${file.counts.outlines.toLocaleString()} areas`);
        if (lines) parts.push(`runs and lifts for ${file.counts.bundledRuns.toLocaleString()}`);
        tail = `${parts.join(', ')} from zoom ${OUTLINE_MIN_ZOOM}`;
      }
      onStatus(`${head} · ${tail}`);
    };

    const applySettings = () => {
      const filter = areaFilter(settings);
      for (const id of AREA_LAYERS) {
        if (map.getLayer(id)) map.setFilter(id, filter);
      }
      const visibility = settings.showDetail ? 'visible' : 'none';
      for (const id of OUTLINE_LAYERS) {
        if (!map.getLayer(id)) continue;
        map.setFilter(id, filter);
        map.setLayoutProperty(id, 'visibility', visibility);
      }
      const linesFilter = lineFilter(settings);
      for (const id of LINE_LAYERS) {
        if (!map.getLayer(id)) continue;
        map.setFilter(id, linesFilter);
        map.setLayoutProperty(id, 'visibility', visibility);
      }
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    const addOutlineLayers = (data: FeatureCollection<MultiPolygon>) => {
      map.addSource(OUTLINES_SRC, { type: 'geojson', data });
      map.addLayer(
        {
          id: OUTLINE_FILL,
          type: 'fill',
          source: OUTLINES_SRC,
          minzoom: OUTLINE_MIN_ZOOM,
          paint: { 'fill-color': COLOR.boundary, 'fill-opacity': 0.08 },
        },
        AREA_HALO
      );
      map.addLayer(
        {
          id: OUTLINE_CASING,
          type: 'line',
          source: OUTLINES_SRC,
          minzoom: OUTLINE_MIN_ZOOM,
          layout: { 'line-join': 'round' },
          paint: { 'line-color': 'rgba(15, 23, 42, 0.55)', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.6, 13, 3] },
        },
        AREA_HALO
      );
      map.addLayer(
        {
          id: OUTLINE_LINE,
          type: 'line',
          source: OUTLINES_SRC,
          minzoom: OUTLINE_MIN_ZOOM,
          layout: { 'line-join': 'round' },
          paint: { 'line-color': COLOR.boundary, 'line-opacity': 0.95, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.8, 13, 1.6] },
        },
        AREA_HALO
      );
      outlinesShown = true;
    };

    const addLineLayers = (data: PreparedLines) => {
      map.addSource(RUNS_SRC, { type: 'geojson', data: data.runs });
      map.addSource(LIFTS_SRC, { type: 'geojson', data: data.lifts });
      const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
      map.addLayer(
        {
          id: RUN_CASING,
          type: 'line',
          source: RUNS_SRC,
          minzoom: RUN_MIN_ZOOM,
          layout: round,
          paint: {
            // A light casing keeps black and blue runs readable on satellite and dark basemaps alike.
            'line-color': 'rgba(255, 255, 255, 0.85)',
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.4, 12, 3.2, 15, 6],
          },
        },
        AREA_HALO
      );
      map.addLayer(
        {
          id: RUN_LINE,
          type: 'line',
          source: RUNS_SRC,
          minzoom: RUN_MIN_ZOOM,
          layout: round,
          paint: {
            'line-color': RUN_COLOR_EXPR,
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.7, 12, 1.7, 15, 3.4],
          },
        },
        AREA_HALO
      );
      map.addLayer(
        {
          id: LIFT_CASING,
          type: 'line',
          source: LIFTS_SRC,
          minzoom: RUN_MIN_ZOOM,
          paint: {
            'line-color': 'rgba(15, 23, 42, 0.9)',
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.1, 12, 2.6, 15, 4.4],
          },
        },
        AREA_HALO
      );
      map.addLayer(
        {
          id: LIFT_LINE,
          type: 'line',
          source: LIFTS_SRC,
          minzoom: RUN_MIN_ZOOM,
          paint: {
            'line-color': LIFT_COLOR,
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 12, 1.9, 15, 3.2],
            'line-dasharray': [2.6, 1.2],
          },
        },
        AREA_HALO
      );
    };

    // The points are the view. Boundaries, runs and lifts are an extra: when their files fail to load, or
    // come from a different build than the points, the view carries on without them and says so once.
    const loadDetail = async () => {
      detail = 'loading';
      report();
      const [outlinesResult, linesResult] = await Promise.allSettled([
        fetchCachedJson<OutlinesFile>(dataUrl('ski-area-outlines.json')),
        fetchCachedJson<RunsFile>(dataUrl('ski-runs.json')),
      ]);
      if (disposed || !map.getStyle()) return;
      try {
        if (outlinesResult.status === 'fulfilled' && outlinesResult.value.build === file.build) {
          addOutlineLayers(prepareOutlines(outlinesResult.value, areas));
        }
        if (linesResult.status === 'fulfilled' && linesResult.value.build === file.build) {
          addLineLayers(prepareLines(linesResult.value, areas));
          lines = linesResult.value;
        }
        for (const id of CLICKABLE_DETAIL) {
          if (!map.getLayer(id) || id === OUTLINE_FILL) continue;
          map.on('mouseenter', id, onEnter);
          map.on('mouseleave', id, onLeave);
        }
        detail = outlinesShown || lines ? 'ready' : 'failed';
        applySettings();
      } catch {
        detail = 'failed';
      }
      report();
    };

    const maybeLoadDetail = () => {
      if (disposed || detail !== 'idle' || !settings.showDetail || map.getZoom() < DETAIL_LOAD_ZOOM) return;
      void loadDetail();
    };

    const onClick = (e: MapMouseEvent) => {
      const layers = [AREA_DOTS, ...CLICKABLE_DETAIL].filter((id) => map.getLayer(id));
      if (!layers.length) return;
      const pad = 4;
      const box: [PointLike, PointLike] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      const hits = map.queryRenderedFeatures(box, { layers });
      if (!hits.length) return;
      const hit = (id: string) => hits.find((h) => h.layer.id === id);

      // An area's own point wins over the run or lift it sits on, and those win over the boundary fill.
      const dot = hit(AREA_DOTS);
      const lift = hit(LIFT_LINE);
      const run = hit(RUN_LINE);
      const outline = hit(OUTLINE_FILL);
      const areaIdx = Number((dot ?? (lift || run ? undefined : outline))?.properties?.i ?? -1);
      if (areas.records[areaIdx]) {
        onSelect(describeArea(areas.records[areaIdx]));
      } else if (lift && lines?.lifts[Number(lift.properties?.k)]) {
        onSelect(describeLift(lines.lifts[Number(lift.properties?.k)], lines, areas, e.lngLat.lng, e.lngLat.lat));
      } else if (run && lines?.runs[Number(run.properties?.k)]) {
        onSelect(describeRun(lines.runs[Number(run.properties?.k)], lines, areas, e.lngLat.lng, e.lngLat.lat));
      }
    };

    map.on('click', onClick);
    map.on('mouseenter', AREA_DOTS, onEnter);
    map.on('mouseleave', AREA_DOTS, onLeave);
    map.on('zoom', maybeLoadDetail);

    report();
    maybeLoadDetail();

    return {
      update(next) {
        settings = readSettings(next);
        applySettings();
        maybeLoadDetail();
        report();
      },
      cleanup() {
        disposed = true;
        map.off('click', onClick);
        map.off('zoom', maybeLoadDetail);
        for (const id of [AREA_DOTS, RUN_LINE, LIFT_LINE]) {
          map.off('mouseenter', id, onEnter);
          map.off('mouseleave', id, onLeave);
        }
        map.getCanvas().style.cursor = '';
        for (const id of [...AREA_LAYERS, ...DETAIL_LAYERS]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const id of [AREAS_SRC, OUTLINES_SRC, RUNS_SRC, LIFTS_SRC]) {
          if (map.getSource(id)) map.removeSource(id);
        }
      },
    };
  },
});
