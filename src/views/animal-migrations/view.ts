import type { Feature, FeatureCollection, MultiLineString, Point } from 'geojson';
import type { FilterSpecification, GeoJSONSource, MapMouseEvent, PointLike } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const TRACKS_SRC = 'animal-migrations-tracks-src';
const TAILS_SRC = 'animal-migrations-tails-src';
const HEADS_SRC = 'animal-migrations-heads-src';

const TRACK_LINE = 'animal-migrations-tracks-line';
const TRACK_BRIDGE = 'animal-migrations-tracks-bridge';
const TRACK_HIGHLIGHT = 'animal-migrations-tracks-highlight';
const TAIL_GLOW = 'animal-migrations-tails-glow';
const TAIL_LINE = 'animal-migrations-tails-line';
const HEAD_HALO = 'animal-migrations-heads-halo';
const HEAD_DOT = 'animal-migrations-heads-dot';

/** Every layer the view adds, topmost first. */
const ALL_LAYERS = [HEAD_DOT, HEAD_HALO, TAIL_LINE, TAIL_GLOW, TRACK_HIGHLIGHT, TRACK_BRIDGE, TRACK_LINE];

/** Days of track drawn behind each head. */
const TAIL_DAYS = 30;
/** Fixes up to this many days apart are joined by a solid line. */
const SOLID_GAP_DAYS = 10;
/** Longer gaps up to this many days are joined by a dashed line; beyond it the track breaks. */
const BRIDGE_GAP_DAYS = 60;
/** Running-median window, in fixes, for the daily solar-geolocator tracks. */
const MEDIAN_WINDOW = 5;
/** Longest great-circle step, in degrees of arc, before a leg gets intermediate points. */
const ARC_STEP_DEG = 2;

const PLAY_TICK_MS = 50;
const PLAY_DAYS_PER_TICK = 0.4;
const DEFAULT_DAY = 244;

const DAY_MS = 86_400_000;
const DEG = Math.PI / 180;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * One row per Movebank package in public/data/animal-migrations.json. The key and name
 * repeat the pipeline's; the counts and years in the legend come from its last run.
 */
const SPECIES: { key: string; name: string; color: string; note: string }[] = [
  { key: 'bar-tailed-godwit', name: 'Bar-tailed godwit', color: '#fb923c', note: '18 birds, 2013–2014' },
  { key: 'hudsonian-godwit', name: 'Hudsonian godwit', color: '#fde047', note: '12 birds, 2019–2021' },
  { key: 'sabines-gull', name: "Sabine's gull", color: '#f9a8d4', note: '26 birds, 2008–2012' },
  { key: 'stejnegers-petrel', name: "Stejneger's petrel", color: '#a78bfa', note: '10 birds, 2020–2022' },
  { key: 'long-tailed-jaeger', name: 'Long-tailed jaeger', color: '#ef4444', note: '9 birds, 2008' },
  { key: 'far-eastern-curlew', name: 'Far Eastern curlew', color: '#e879f9', note: '4 birds, 2017–2021' },
  { key: 'common-cuckoo', name: 'Common cuckoo', color: '#a3e635', note: '31 birds, 2015–2020' },
  { key: 'galapagos-albatross', name: 'Galápagos albatross', color: '#f1f5f9', note: '28 birds, 2008' },
  { key: 'blue-whale', name: 'Blue whale', color: '#60a5fa', note: '143 whales, 1993–2009' },
  { key: 'humpback-whale', name: 'Humpback whale', color: '#2dd4bf', note: '50 whales, 2008–2011' },
  { key: 'loggerhead-turtle', name: 'Loggerhead turtle', color: '#38bdf8', note: '12 turtles, 2015–2019' },
  { key: 'green-turtle', name: 'Green turtle', color: '#4ade80', note: '1 turtle, 2015–2016' },
];
const FALLBACK_COLOR = '#e2e8f0';
const COLOR_BY_KEY = new Map(SPECIES.map((s) => [s.key, s.color]));

const SENSOR_LABELS: Record<string, string> = {
  'solar-geolocator': 'Solar geolocator',
  'argos-doppler-shift': 'Argos Doppler shift',
  gps: 'GPS',
};

type LngLat = [number, number];

interface SpeciesRow {
  key: string;
  name: string;
  taxon: string;
  study: string;
  sensors: string[];
  doi: string;
  license: string;
  licenseUrl: string;
  citation: string;
  paper: string;
  sourceUrl: string;
  individuals: number;
  vertices: number;
  years: [number, number];
  stays?: boolean;
}

interface RawTrack {
  sp: number;
  id: string;
  t0: string;
  /** Flat [dayOffset, lon, lat, ...] counted from t0. */
  p: number[];
  /** Days spent at each vertex (stationary-period files only). */
  stay?: number[];
}

interface MigrationData {
  retrieved: string;
  species: SpeciesRow[];
  tracks: RawTrack[];
}

const LEG_SOLID = 0;
const LEG_BRIDGE = 1;
const LEG_BREAK = 2;
const LEG_STAY = 3;

interface Track {
  tid: number;
  species: SpeciesRow;
  color: string;
  id: string;
  /** Days since 1970-01-01 UTC, ascending. */
  day: number[];
  lon: number[];
  lat: number[];
  /** Kind of the leg from vertex i to i + 1. */
  leg: number[];
  /** Vertices in the source file, before stationary periods are expanded. */
  sourceVertices: number;
  smoothed: boolean;
  firstYear: number;
  lastYear: number;
}

interface Prepared {
  tracks: Track[];
  trackLines: FeatureCollection<MultiLineString>;
}

function clampDay(value: number): number {
  return Math.max(1, Math.min(365, value));
}

function monthAndDay(dayOfYear: number): [number, number] {
  let rem = Math.floor(clampDay(dayOfYear));
  let month = 0;
  while (month < 11 && rem > MONTH_DAYS[month]) {
    rem -= MONTH_DAYS[month];
    month += 1;
  }
  return [month, rem];
}

function formatDayOfYear(dayOfYear: number): string {
  const [month, dom] = monthAndDay(dayOfYear);
  return `${dom} ${MONTH_NAMES[month]}`;
}

function formatDate(absDay: number): string {
  const d = new Date(Math.floor(absDay) * DAY_MS);
  return `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function formatPosition(lon: number, lat: number): string {
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * The absolute day on which `year` reaches the shared calendar's day-of-year. The shared
 * calendar has 365 days, so 29 February is passed between two of its days.
 */
function absoluteDay(year: number, dayOfYear: number): number {
  const jan1 = Date.UTC(year, 0, 1) / DAY_MS;
  const leapShift = isLeapYear(year) && dayOfYear >= 60 ? 1 : 0;
  return jan1 + (dayOfYear - 1) + leapShift;
}

function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function toVector(lon: number, lat: number): [number, number, number] {
  const cosLat = Math.cos(lat * DEG);
  return [cosLat * Math.cos(lon * DEG), cosLat * Math.sin(lon * DEG), Math.sin(lat * DEG)];
}

function arcDegrees(a: LngLat, b: LngLat): number {
  const p = toVector(a[0], a[1]);
  const q = toVector(b[0], b[1]);
  const dot = Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]));
  return Math.acos(dot) / DEG;
}

/** The point a fraction `f` of the way along the great circle from a to b. */
function alongGreatCircle(a: LngLat, b: LngLat, f: number): LngLat {
  const p = toVector(a[0], a[1]);
  const q = toVector(b[0], b[1]);
  const dot = Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);
  if (sinOmega < 1e-9) return f < 0.5 ? a : b;
  const wa = Math.sin((1 - f) * omega) / sinOmega;
  const wb = Math.sin(f * omega) / sinOmega;
  const x = wa * p[0] + wb * q[0];
  const y = wa * p[1] + wb * q[1];
  const z = wa * p[2] + wb * q[2];
  return [Math.atan2(y, x) / DEG, Math.asin(Math.max(-1, Math.min(1, z))) / DEG];
}

/** Appends b to a path that ends at a, with great-circle points between them on a long leg. */
function appendLeg(path: LngLat[], a: LngLat, b: LngLat): void {
  const steps = Math.ceil(arcDegrees(a, b) / ARC_STEP_DEG);
  for (let s = 1; s < steps; s++) path.push(alongGreatCircle(a, b, s / steps));
  path.push(b);
}

function densify(points: LngLat[]): LngLat[] {
  if (points.length === 0) return [];
  const path: LngLat[] = [points[0]];
  for (let i = 1; i < points.length; i++) appendLeg(path, points[i - 1], points[i]);
  return path;
}

/**
 * Cuts a path wherever it crosses ±180°, ending one piece on the meridian and starting the
 * next on its other side, so no segment is drawn the long way round the globe.
 */
function splitAtAntimeridian(path: LngLat[]): LngLat[][] {
  const pieces: LngLat[][] = [[]];
  let prev: LngLat | null = null;
  for (const point of path) {
    if (prev && Math.abs(point[0] - prev[0]) > 180) {
      const sign = prev[0] > 0 ? 1 : -1;
      const edge = sign * 180;
      const span = point[0] + sign * 360 - prev[0];
      const frac = Math.abs(span) < 1e-9 ? 0 : (edge - prev[0]) / span;
      const crossLat = round3(prev[1] + frac * (point[1] - prev[1]));
      pieces[pieces.length - 1].push([edge, crossLat]);
      pieces.push([[-edge, crossLat]]);
    }
    pieces[pieces.length - 1].push([round3(point[0]), round3(point[1])]);
    prev = point;
  }
  return pieces.filter((piece) => piece.length >= 2);
}

function toLineCoordinates(points: LngLat[]): LngLat[][] {
  return splitAtAntimeridian(densify(points));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Centred running median over the fixes of one track. The window never reaches across a
 * gap in the fixes and shrinks symmetrically at the ends of a run, so the first and last
 * fix of every run stay where the source puts them. Longitudes are unwrapped around the
 * centre fix before the median, which keeps tracks that straddle ±180° intact.
 */
function runningMedian(day: number[], lon: number[], lat: number[]): { lon: number[]; lat: number[] } {
  const half = MEDIAN_WINDOW >> 1;
  const n = day.length;
  const outLon = new Array<number>(n);
  const outLat = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let before = 0;
    while (before < half && i - before > 0 && day[i - before] - day[i - before - 1] <= SOLID_GAP_DAYS) before++;
    let after = 0;
    while (after < half && i + after < n - 1 && day[i + after + 1] - day[i + after] <= SOLID_GAP_DAYS) after++;
    const reach = Math.min(before, after);
    const lons: number[] = [];
    const lats: number[] = [];
    for (let j = i - reach; j <= i + reach; j++) {
      lons.push(lon[i] + wrapLon(lon[j] - lon[i]));
      lats.push(lat[j]);
    }
    outLon[i] = wrapLon(median(lons));
    outLat[i] = median(lats);
  }
  return { lon: outLon, lat: outLat };
}

function buildTrack(raw: RawTrack, tid: number, species: SpeciesRow): Track {
  const t0 = Date.parse(`${raw.t0}T00:00:00Z`) / DAY_MS;
  const count = Math.floor(raw.p.length / 3);
  let day: number[] = [];
  let lon: number[] = [];
  let lat: number[] = [];
  for (let i = 0; i < count; i++) {
    day.push(t0 + raw.p[i * 3]);
    lon.push(raw.p[i * 3 + 1]);
    lat.push(raw.p[i * 3 + 2]);
  }

  // Daily geolocator fixes are coarse; stationary-period files are already site estimates.
  const smoothed = species.sensors[0] === 'solar-geolocator' && !raw.stay;
  if (smoothed) ({ lon, lat } = runningMedian(day, lon, lat));

  // A stationary period becomes two vertices at one site: arrival and departure.
  const stayEnd = new Set<number>();
  if (raw.stay) {
    const d: number[] = [];
    const x: number[] = [];
    const y: number[] = [];
    for (let i = 0; i < count; i++) {
      d.push(day[i]);
      x.push(lon[i]);
      y.push(lat[i]);
      const stay = raw.stay[i] ?? 0;
      if (stay > 0) {
        stayEnd.add(d.length);
        d.push(day[i] + stay);
        x.push(lon[i]);
        y.push(lat[i]);
      }
    }
    day = d;
    lon = x;
    lat = y;
  }

  const leg: number[] = [];
  for (let i = 0; i + 1 < day.length; i++) {
    const gap = day[i + 1] - day[i];
    if (stayEnd.has(i + 1)) leg.push(LEG_STAY);
    else if (gap <= SOLID_GAP_DAYS) leg.push(LEG_SOLID);
    else if (gap <= BRIDGE_GAP_DAYS) leg.push(LEG_BRIDGE);
    else leg.push(LEG_BREAK);
  }

  return {
    tid,
    species,
    color: COLOR_BY_KEY.get(species.key) ?? FALLBACK_COLOR,
    id: raw.id,
    day,
    lon,
    lat,
    leg,
    sourceVertices: count,
    smoothed,
    firstYear: new Date(day[0] * DAY_MS).getUTCFullYear(),
    lastYear: new Date(day[day.length - 1] * DAY_MS).getUTCFullYear(),
  };
}

/** The whole track of one individual: solid runs, and the dashed bridges across its gaps. */
function buildTrackFeatures(track: Track): Feature<MultiLineString>[] {
  const solid: LngLat[][] = [];
  const bridges: LngLat[][] = [];
  let run: LngLat[] = [[track.lon[0], track.lat[0]]];
  const closeRun = () => {
    if (run.length >= 2) solid.push(...toLineCoordinates(run));
  };
  for (let i = 0; i < track.leg.length; i++) {
    const next: LngLat = [track.lon[i + 1], track.lat[i + 1]];
    if (track.leg[i] === LEG_SOLID || track.leg[i] === LEG_STAY) {
      run.push(next);
      continue;
    }
    closeRun();
    if (track.leg[i] === LEG_BRIDGE) {
      bridges.push(...toLineCoordinates([[track.lon[i], track.lat[i]], next]));
    }
    run = [next];
  }
  closeRun();

  const properties = { tid: track.tid, sp: track.species.key, color: track.color };
  const features: Feature<MultiLineString>[] = [];
  if (solid.length > 0) {
    features.push({
      type: 'Feature',
      geometry: { type: 'MultiLineString', coordinates: solid },
      properties: { ...properties, bridge: 0 },
    });
  }
  if (bridges.length > 0) {
    features.push({
      type: 'Feature',
      geometry: { type: 'MultiLineString', coordinates: bridges },
      properties: { ...properties, bridge: 1 },
    });
  }
  return features;
}

let preparedFor: MigrationData | null = null;
let prepared: Prepared | null = null;

function prepare(data: MigrationData): Prepared {
  if (prepared && preparedFor === data) return prepared;
  const tracks = data.tracks
    .filter((raw) => raw.p.length >= 3 && data.species[raw.sp])
    .map((raw, tid) => buildTrack(raw, tid, data.species[raw.sp]));
  prepared = {
    tracks,
    trackLines: { type: 'FeatureCollection', features: tracks.flatMap(buildTrackFeatures) },
  };
  preparedFor = data;
  return prepared;
}

interface Located {
  /** Vertex at or before the requested day. */
  index: number;
  position: LngLat;
  /** Kind of the leg the day falls in, or null when it lands exactly on a vertex. */
  leg: number | null;
}

/** Where an individual was on an absolute day, or null when it was not being tracked. */
function locate(track: Track, absDay: number): Located | null {
  const { day, lon, lat } = track;
  const last = day.length - 1;
  if (absDay < day[0] || absDay > day[last]) return null;
  let lo = 0;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (day[mid] <= absDay) lo = mid;
    else hi = mid - 1;
  }
  if (lo === last || day[lo] === absDay) {
    return { index: lo, position: [lon[lo], lat[lo]], leg: null };
  }
  if (track.leg[lo] === LEG_BREAK) return null;
  const f = (absDay - day[lo]) / (day[lo + 1] - day[lo]);
  return {
    index: lo,
    position: alongGreatCircle([lon[lo], lat[lo]], [lon[lo + 1], lat[lo + 1]], f),
    leg: track.leg[lo],
  };
}

/** The path an individual covered in the TAIL_DAYS before `absDay`, oldest point first. */
function tailPoints(track: Track, absDay: number, head: Located): LngLat[] {
  const { day, lon, lat } = track;
  const start = absDay - TAIL_DAYS;
  const points: LngLat[] = [head.position];
  for (let k = head.index; k >= 0; k--) {
    if (day[k] < start) {
      const f = (start - day[k]) / (day[k + 1] - day[k]);
      points.push(alongGreatCircle([lon[k], lat[k]], [lon[k + 1], lat[k + 1]], f));
      break;
    }
    // A head that rests on its own vertex has that point already.
    if (k !== head.index || head.leg !== null) points.push([lon[k], lat[k]]);
    if (k > 0 && track.leg[k - 1] === LEG_BREAK) break;
  }
  return points.reverse();
}

interface Frame {
  heads: FeatureCollection<Point>;
  tails: FeatureCollection<MultiLineString>;
  animals: number;
  species: number;
}

/** Every head and tail on one day of the shared calendar, across all the years tracked. */
function buildFrame(tracks: Track[], dayOfYear: number, speciesKey: string): Frame {
  const heads: Feature<Point>[] = [];
  const tails: Feature<MultiLineString>[] = [];
  const animals = new Set<number>();
  const species = new Set<string>();
  for (const track of tracks) {
    if (speciesKey !== 'all' && track.species.key !== speciesKey) continue;
    for (let year = track.firstYear; year <= track.lastYear; year++) {
      const absDay = absoluteDay(year, dayOfYear);
      const head = locate(track, absDay);
      if (!head) continue;
      animals.add(track.tid);
      species.add(track.species.key);
      const properties = { tid: track.tid, sp: track.species.key, color: track.color, abs: absDay };
      heads.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [round3(head.position[0]), round3(head.position[1])] },
        properties,
      });
      const coordinates = toLineCoordinates(tailPoints(track, absDay, head));
      if (coordinates.length > 0) {
        tails.push({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates }, properties });
      }
    }
  }
  return {
    heads: { type: 'FeatureCollection', features: heads },
    tails: { type: 'FeatureCollection', features: tails },
    animals: animals.size,
    species: species.size,
  };
}

/** Solid runs (bridge 0) or dashed bridges (bridge 1) of one species, or of all of them. */
function trackFilter(speciesKey: string, bridge: 0 | 1): FilterSpecification {
  const clauses: FilterSpecification[] = [['==', ['get', 'bridge'], bridge]];
  if (speciesKey !== 'all') clauses.push(['==', ['get', 'sp'], speciesKey]);
  return clauses.length === 1 ? clauses[0] : (['all', ...clauses] as FilterSpecification);
}

/** A bare DOI wraps inside the narrow citation badge; its https form does not. */
function shortDoi(citation: string): string {
  return citation.replace(/https?:\/\/(dx\.)?doi\.org\//g, 'doi:');
}

function sensorLabel(track: Track): string {
  const names = track.species.sensors.map((s) => SENSOR_LABELS[s] ?? s).join(' + ');
  if (track.smoothed) return `${names} (coarse: drawn through a ${MEDIAN_WINDOW}-fix running median)`;
  if (track.species.stays) return `${names} (stationary sites, joined by great-circle legs)`;
  return names;
}

function describeHead(track: Track, head: Located): string {
  const { day } = track;
  if (head.leg === LEG_STAY) {
    return `Stationary site, ${formatDate(day[head.index])} – ${formatDate(day[head.index + 1])}`;
  }
  if (head.leg === null) {
    const staying = track.leg[head.index] === LEG_STAY || track.leg[head.index - 1] === LEG_STAY;
    return staying ? 'Stationary site' : track.smoothed ? 'Fix (running median)' : 'Fix';
  }
  const gap = Math.round(day[head.index + 1] - day[head.index]);
  const between = `${formatDate(day[head.index])} and ${formatDate(day[head.index + 1])}`;
  if (track.species.stays) return `In flight between sites, ${between}`;
  return `Great-circle estimate between fixes ${gap} day${gap === 1 ? '' : 's'} apart (${between})`;
}

export default defineView({
  id: 'animal-migrations',
  category: 'nature',
  order: 35,
  title: 'Tracked Animal Migrations',
  shortTitle: 'Animal Migrations',
  badge: '344 Tagged Animals',
  subtitle:
    '344 tagged birds, whales and sea turtles from 12 Movebank studies, each drawing its own track across one shared calendar year.',
  tags: ['migration', 'animals', 'birds', 'whales', 'turtles', 'tracking', 'movebank', 'nature'],
  source: {
    label: 'Movebank Data Repository — 12 data packages (11 CC0 1.0; bar-tailed godwit CC BY 4.0, Battley, Lisovski & Conklin 2024)',
    url: 'https://datarepository.movebank.org',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [-150, 12], zoom: 1.9, pitch: 0 },
  },
  controls: [
    {
      id: 'species',
      type: 'select',
      label: 'Species',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All 12 species' },
        ...SPECIES.map((s) => ({ value: s.key, label: s.name })),
      ],
    },
    {
      id: 'day',
      type: 'range',
      label: 'Day of Year',
      min: 1,
      max: 365,
      step: 1,
      defaultValue: DEFAULT_DAY,
      format: formatDayOfYear,
    },
    {
      id: 'showTracks',
      type: 'toggle',
      label: 'Faint Full-Year Tracks',
      defaultValue: true,
    },
    {
      id: 'autoplay',
      type: 'toggle',
      label: 'Auto-Advance Calendar',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Species — tracks from 1993 to 2022, folded onto one calendar year',
    stops: [
      ...SPECIES.map((s) => ({ color: s.color, label: `${s.name} — ${s.note}` })),
      {
        color: '#ffffff',
        label: `Dot: where an animal was on this day, one dot for each year it was tracked; line behind it: the ${TAIL_DAYS} days before`,
      },
      {
        color: '#64748b',
        label: `Dashed: ${SOLID_GAP_DAYS + 1}–${BRIDGE_GAP_DAYS} days without a fix, joined by a great circle; longer gaps are left open`,
      },
    ],
  },
  // Every bookmark pauses the calendar on the day its description names. The counts are
  // heads on that day in public/data/animal-migrations.json.
  bookmarks: [
    {
      label: 'High Arctic Gull Colony, 1 Aug',
      description:
        'Every Sabine’s gull track starts at this colony at 75.8°N on 1 Aug. From December to February 19 of the 26 birds are off Peru (about 80°W, 8°S) and 2 are in the Benguela off Namibia and South Africa',
      camera: { center: [-96.3, 75.8], zoom: 2.3, pitch: 0 },
      controls: { species: 'sabines-gull', day: 213, showTracks: true, autoplay: false },
    },
    {
      label: 'Godwit 6YBWW Leaves Manawatū, 19 Mar',
      description:
        'Its last day in New Zealand in 2013: it is on the Yellow Sea coast by 27 Mar, on Alaska’s North Slope (69.1°N) by 27 May, leaves the Alaska Peninsula 2 Oct and is home by 11 Oct',
      camera: { center: [175.36, -40.78], zoom: 3.2, pitch: 0 },
      controls: { species: 'bar-tailed-godwit', day: 78, showTracks: true, autoplay: false },
    },
    {
      label: 'Petrels off Chile, 9 Feb',
      description:
        'All 10 Stejneger’s petrels are in the south-east Pacific (about 83°W, 45°S), as they are January to March; June to August they are east of Japan (170–178°E, 35–40°N): a loop of the whole Pacific',
      camera: { center: [-85, -46], zoom: 2.6, pitch: 0 },
      controls: { species: 'stejnegers-petrel', day: 40, showTracks: true, autoplay: false },
    },
    {
      label: 'Humpbacks off the Reef, 15 Jul',
      description:
        'East Australian humpbacks are at 20–25°S off the Great Barrier Reef on this day and at 61–66°S from December to May; their tracks run to the southernmost fix at 70°S',
      camera: { center: [158, -46], zoom: 2.4, pitch: 0 },
      controls: { species: 'humpback-whale', day: 196, showTracks: true, autoplay: false },
    },
    {
      label: 'Yellow Sea Refuelling Coast, 4 Apr',
      description:
        '17 of the 18 bar-tailed godwits are on this coast (the last arrives by 16 Apr) with 2 of the 4 Far Eastern curlews; a third curlew stops here in other months, on the East Asian–Australasian flyway',
      camera: { center: [124, 40], zoom: 4.2, pitch: 0 },
      controls: { species: 'all', day: 94, showTracks: true, autoplay: false },
    },
  ],
  async mount(map, controls, onSelect, onStatus, setControls) {
    onStatus('Loading 344 tracked animals from 12 Movebank packages…');

    const data = await fetchCachedJson<MigrationData>(dataUrl('animal-migrations.json'));

    if (!map.getStyle()) {
      return { cleanup() {} };
    }

    const { tracks, trackLines } = prepare(data);

    let speciesKey = String(controls.species ?? 'all');
    let sliderDay = clampDay(Number(controls.day ?? DEFAULT_DAY));
    let showTracks = Boolean(controls.showTracks ?? true);
    let playing = Boolean(controls.autoplay ?? true);
    // The calendar position drawn. It moves in fractions of a day while it plays; the
    // slider follows it in whole days, so a remount carries on from the slider's day.
    let playhead = sliderDay;
    let selectedTid = -1;
    let shownStatus = '';
    let timerId: number | null = null;

    const frame = buildFrame(tracks, playhead, speciesKey);
    map.addSource(TRACKS_SRC, { type: 'geojson', data: trackLines });
    map.addSource(TAILS_SRC, { type: 'geojson', data: frame.tails });
    map.addSource(HEADS_SRC, { type: 'geojson', data: frame.heads });

    const trackVisibility = () => (showTracks ? 'visible' : 'none');

    map.addLayer({
      id: TRACK_LINE,
      type: 'line',
      source: TRACKS_SRC,
      filter: trackFilter(speciesKey, 0),
      layout: { visibility: trackVisibility(), 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.8, 5, 1.3],
        'line-opacity': 0.34,
      },
    });

    map.addLayer({
      id: TRACK_BRIDGE,
      type: 'line',
      source: TRACKS_SRC,
      filter: trackFilter(speciesKey, 1),
      layout: { visibility: trackVisibility() },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.8, 5, 1.3],
        'line-opacity': 0.34,
        'line-dasharray': [2, 3],
      },
    });

    // The clicked individual's whole track, shown even when the faint tracks are off.
    map.addLayer({
      id: TRACK_HIGHLIGHT,
      type: 'line',
      source: TRACKS_SRC,
      filter: ['==', ['get', 'tid'], selectedTid],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.8, 5, 3],
        'line-opacity': 0.9,
      },
    });

    map.addLayer({
      id: TAIL_GLOW,
      type: 'line',
      source: TAILS_SRC,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 4, 5, 8],
        'line-opacity': 0.22,
        'line-blur': 3,
      },
    });

    map.addLayer({
      id: TAIL_LINE,
      type: 'line',
      source: TAILS_SRC,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.5, 5, 2.6],
        'line-opacity': 0.95,
      },
    });

    map.addLayer({
      id: HEAD_HALO,
      type: 'circle',
      source: HEADS_SRC,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 5.5, 5, 10],
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.28,
        'circle-blur': 0.6,
      },
    });

    map.addLayer({
      id: HEAD_DOT,
      type: 'circle',
      source: HEADS_SRC,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 2.6, 5, 4.6],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1,
      },
    });

    const render = () => {
      const next = buildFrame(tracks, playhead, speciesKey);
      (map.getSource(TAILS_SRC) as GeoJSONSource | undefined)?.setData(next.tails);
      (map.getSource(HEADS_SRC) as GeoJSONSource | undefined)?.setData(next.heads);
      const scope =
        speciesKey === 'all'
          ? `${next.species} species`
          : (SPECIES.find((s) => s.key === speciesKey)?.name ?? speciesKey);
      const status =
        `${formatDayOfYear(playhead)} · ${next.animals} animal${next.animals === 1 ? '' : 's'} tracked on this day` +
        ` · ${scope} · ${playing ? 'playing' : 'paused on the slider’s day'} · click a dot or line`;
      if (status !== shownStatus) {
        shownStatus = status;
        onStatus(status);
      }
    };

    const stopTimer = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const startTimer = () => {
      if (timerId !== null) return;
      timerId = window.setInterval(() => {
        playhead += PLAY_DAYS_PER_TICK;
        if (playhead >= 366) playhead -= 365;
        // The slider follows in whole days. `sliderDay` is set first, so the `update`
        // this causes finds the day it already has and leaves the playhead alone.
        const day = Math.floor(playhead);
        if (day !== sliderDay) {
          sliderDay = day;
          setControls({ day });
        }
        render();
      }, PLAY_TICK_MS);
    };

    render();
    if (playing) startTimer();

    const selectTrack = (tid: number) => {
      selectedTid = tid;
      if (map.getLayer(TRACK_HIGHLIGHT)) map.setFilter(TRACK_HIGHLIGHT, ['==', ['get', 'tid'], tid]);
    };

    const onMapClick = (e: MapMouseEvent) => {
      const layers = [HEAD_DOT, TAIL_LINE, TRACK_HIGHLIGHT, TRACK_LINE, TRACK_BRIDGE].filter((id) => map.getLayer(id));
      if (layers.length === 0) return;
      const box: [PointLike, PointLike] = [
        [e.point.x - 6, e.point.y - 6],
        [e.point.x + 6, e.point.y + 6],
      ];
      const hits = map.queryRenderedFeatures(box, { layers });
      const hit = hits.find((h) => h.layer.id === HEAD_DOT) ?? hits.find((h) => h.layer.id === TAIL_LINE) ?? hits[0];
      const track = hit ? tracks[Number(hit.properties?.tid)] : undefined;
      if (!hit || !track) {
        selectTrack(-1);
        onSelect(null);
        return;
      }
      selectTrack(track.tid);

      const sp = track.species;
      const first = track.day[0];
      const last = track.day[track.day.length - 1];
      const unit = sp.stays ? 'stationary site' : 'daily fix';
      const plural = sp.stays ? 'stationary sites' : 'daily fixes';
      const properties: Record<string, string | number> = {};

      // A dot or tail belongs to one day of one tracked year; a faint track does not.
      // The inspector is filled once, by the click, and the calendar may play on under
      // it, so the date and the position are labelled as those of the day clicked.
      const absDay = hit.layer.id === HEAD_DOT || hit.layer.id === TAIL_LINE ? Number(hit.properties?.abs) : NaN;
      const head = Number.isFinite(absDay) ? locate(track, absDay) : null;
      if (head) {
        properties['Day Clicked'] = formatDate(absDay);
        properties['Position That Day'] = formatPosition(head.position[0], head.position[1]);
        properties['Position Is'] = describeHead(track, head);
      }
      properties.Tracked = `${formatDate(first)} – ${formatDate(last)}`;
      properties['Track Points'] = `${track.sourceVertices} ${track.sourceVertices === 1 ? unit : plural}`;
      properties.Sensor = sensorLabel(track);
      properties['Movebank Study'] = sp.study;
      properties.Licence = sp.license;

      const years = track.firstYear === track.lastYear ? `${track.firstYear}` : `${track.firstYear}–${track.lastYear}`;
      onSelect({
        title: `${sp.name} ${track.id}`,
        subtitle: `${sp.taxon} · ${head ? `on ${formatDate(absDay)}, the day clicked` : years}`,
        properties,
        citation: `${shortDoi(sp.citation)} — Described in: ${shortDoi(sp.paper)}`,
        url: sp.sourceUrl,
      });
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };
    const hoverLayers = [HEAD_DOT, TAIL_LINE, TRACK_LINE];

    map.on('click', onMapClick);
    for (const id of hoverLayers) {
      map.on('mouseenter', id, onEnter);
      map.on('mouseleave', id, onLeave);
    }

    return {
      update(next) {
        const nextSpecies = String(next.species ?? 'all');
        const nextDay = clampDay(Number(next.day ?? DEFAULT_DAY));
        const nextShowTracks = Boolean(next.showTracks ?? true);
        const nextPlaying = Boolean(next.autoplay ?? true);

        // Nothing to do when the day the timer put on the slider comes back unchanged.
        if (
          nextSpecies === speciesKey &&
          nextDay === sliderDay &&
          nextShowTracks === showTracks &&
          nextPlaying === playing
        ) {
          return;
        }

        if (nextSpecies !== speciesKey) {
          speciesKey = nextSpecies;
          if (map.getLayer(TRACK_LINE)) map.setFilter(TRACK_LINE, trackFilter(speciesKey, 0));
          if (map.getLayer(TRACK_BRIDGE)) map.setFilter(TRACK_BRIDGE, trackFilter(speciesKey, 1));
          const selected = tracks[selectedTid];
          if (selected && speciesKey !== 'all' && selected.species.key !== speciesKey) {
            selectTrack(-1);
            onSelect(null);
          }
        }

        if (nextShowTracks !== showTracks) {
          showTracks = nextShowTracks;
          for (const id of [TRACK_LINE, TRACK_BRIDGE]) {
            if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', trackVisibility());
          }
        }

        // A day the view did not set is the visitor's or a bookmark's, and it wins:
        // playback carries on from wherever the slider is dropped.
        if (nextDay !== sliderDay) {
          sliderDay = nextDay;
          playhead = nextDay;
        }

        if (nextPlaying !== playing) {
          playing = nextPlaying;
          if (playing) startTimer();
          else stopTimer();
        }
        // Paused, the map shows the slider's day: a whole day, so every head rests on that
        // day's own fix, and a bookmark that sets the day lands on it whatever played before.
        if (!playing) playhead = sliderDay;

        render();
      },
      cleanup() {
        stopTimer();
        map.off('click', onMapClick);
        for (const id of hoverLayers) {
          map.off('mouseenter', id, onEnter);
          map.off('mouseleave', id, onLeave);
        }
        map.getCanvas().style.cursor = '';
        for (const id of ALL_LAYERS) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const src of [HEADS_SRC, TAILS_SRC, TRACKS_SRC]) {
          if (map.getSource(src)) map.removeSource(src);
        }
      },
    };
  },
});
