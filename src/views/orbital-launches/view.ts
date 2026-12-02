import type { Feature, FeatureCollection } from 'geojson';
import type {
  ExpressionSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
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

// ── Data files written by pipelines/build_orbital_launches.py ────────────────

type LaunchRecord = [
  tag: string,
  date: string, // GCAT vague date: `1957 Oct 4 1928:34`, `2021 Jul 27?`
  place: number,
  site: string,
  pad: string,
  vehicle: string,
  agency: string,
  code: string, // LaunchCode: O + S success, F failure, E pad explosion, A pad abort
  flight: string,
  platform: string,
  runway: string,
];

interface SourceMeta {
  citation: string;
  licence: string;
  url: string;
  launchListUrl: string;
  retrieved: string;
  launchListUpdated: string;
  release?: string;
  first: string;
  latest: string;
}

interface LaunchesFile {
  meta: SourceMeta;
  launches: LaunchRecord[];
}

type Mode = 'land' | 'sea' | 'air';

interface SiteCode {
  code: string;
  name: string;
  state: string;
  operator?: string; // name of the organization GCAT gives as the site's Parent
}

interface Place {
  name: string;
  lon: number;
  lat: number;
  mode: Mode;
  error: number; // GCAT's position uncertainty, in degrees
  codes: SiteCode[];
}

interface Named {
  name: string;
  long: string;
}

interface SitesFile {
  meta: SourceMeta;
  places: Place[];
  states: Record<string, Named>;
  agencies: Record<string, Named>;
  platforms: Record<string, { type: string; name: string }>;
  runways: Record<string, Named>;
}

// ── Layers ───────────────────────────────────────────────────────────────────

const SRC = 'orbital-launches-src';
const BUBBLE_LAYER = 'orbital-launches-bubbles';
const FAIL_CASING_LAYER = 'orbital-launches-failures-casing';
const FAIL_LAYER = 'orbital-launches-failures';
const SELECTED_LAYER = 'orbital-launches-selected';
const ICON_LAYER = 'orbital-launches-icons';
const LABEL_LAYER = 'orbital-launches-labels';
const CORE_LAYER = 'orbital-launches-cores';
const ALL_LAYERS = [CORE_LAYER, LABEL_LAYER, ICON_LAYER, SELECTED_LAYER, FAIL_LAYER, FAIL_CASING_LAYER, BUBBLE_LAYER];
const SEA_ICON = 'orbital-launches-sea';
const AIR_ICON = 'orbital-launches-air';
const CORE_ICON = 'orbital-launches-core';
// Side of the blank core image in pixels. Its box in label placement is this times `icon-size`.
const CORE_PX = 16;
// The smallest bubble radius (at zoom 3) that gets a core: a bubble big enough to hold a
// two-line label. Over a smaller bubble a label sticks out and is not taken for its own.
const CORE_MIN_R = 24;

// ── State groups (shared by the legend, the select and the paint) ────────────
//
// The eight colours pass the dataviz palette check for maps (every pair apart for normal,
// protan and deutan vision) on the dark and the light basemaps.

interface StateGroup {
  key: string;
  label: string;
  codes: string[]; // GCAT StateCode values
  color: string;
}

const OTHER_GROUP: StateGroup = { key: 'other', label: 'Other states', codes: [], color: '#a4277a' };
const STATE_GROUPS: StateGroup[] = [
  // GCAT's site codes turn from SU to RU between 1989 (Baikonur) and 1994 (Plesetsk), and
  // Kapustin Yar stays SU to 2008, so the two codes cannot be told apart by year.
  { key: 'su-ru', label: 'Soviet Union and Russia', codes: ['SU', 'RU'], color: '#d64938' },
  { key: 'us', label: 'United States', codes: ['US'], color: '#669ee4' },
  { key: 'cn', label: 'China', codes: ['CN'], color: '#a79f3c' },
  { key: 'guf', label: 'French Guiana', codes: ['GUF'], color: '#19966e' },
  { key: 'j', label: 'Japan', codes: ['J'], color: '#d07cac' },
  { key: 'in', label: 'India', codes: ['IN'], color: '#9260da' },
  { key: 'nz', label: 'New Zealand', codes: ['NZ'], color: '#2e64a6' },
  OTHER_GROUP,
];

const RING = '#f8fafc';
const RING_CASING = '#0b1220';

function groupOfState(stateCode: string): StateGroup {
  return STATE_GROUPS.find((g) => g.codes.includes(stateCode)) ?? OTHER_GROUP;
}

// ── Figures quoted in the legend, the controls and the bookmarks ─────────────
// Counted from public/data/orbital-launches.json (GCAT data update 2 Dec 2026).
// A refresh of the data has to bring these, and the bookmark texts, up to date.

const FIRST_YEAR = 1957;
const LAST_YEAR = 2026;
const DEFAULT_YEAR = 2025;
const LATEST_LAUNCH = '1 Dec 2026';
const LATEST_LAUNCH_SHORT = '1 Dec';

// ── Controls ─────────────────────────────────────────────────────────────────

interface ViewState {
  year: number;
  cumulative: boolean;
  group: string; // a StateGroup key, or 'all'
  failuresOnly: boolean;
  autoplay: boolean;
}

function readState(controls: ControlValues): ViewState {
  const year = Math.round(Number(controls.year ?? DEFAULT_YEAR));
  const group = String(controls.state ?? 'all');
  return {
    year: Math.max(FIRST_YEAR, Math.min(LAST_YEAR, Number.isFinite(year) ? year : DEFAULT_YEAR)),
    cumulative: Boolean(controls.cumulative ?? false),
    group: STATE_GROUPS.some((g) => g.key === group) ? group : 'all',
    failuresOnly: Boolean(controls.failuresOnly ?? false),
    autoplay: Boolean(controls.autoplay ?? false),
  };
}

const PLAY_TICK_MS = 900;

// ── Model: both files indexed for per-year lookups ───────────────────────────

const F = { tag: 0, date: 1, place: 2, site: 3, pad: 4, vehicle: 5, agency: 6, code: 7, flight: 8, platform: 9, runway: 10 } as const;

interface PlaceStats {
  place: Place;
  group: StateGroup;
  rows: LaunchRecord[]; // every row drawn here, in date order
  launches: Uint32Array; // launches (successes and failures) to the end of each year
  failures: Uint32Array; // failures to the end of each year
}

interface Model {
  meta: SourceMeta;
  sites: SitesFile;
  places: PlaceStats[];
}

const models = new WeakMap<LaunchesFile, Model>();

const yearOf = (rec: LaunchRecord) => Number(rec[F.date].slice(0, 4));
const isLaunch = (rec: LaunchRecord) => rec[F.code][1] === 'S' || rec[F.code][1] === 'F';
const isFailure = (rec: LaunchRecord) => rec[F.code][1] === 'F';
/** A site, platform or agency code without the `?` that marks GCAT's doubt. */
const known = (code: string) => code.replace(/\?$/, '');

function getModel(launches: LaunchesFile, sites: SitesFile): Model {
  let model = models.get(launches);
  if (!model) {
    const span = LAST_YEAR - FIRST_YEAR + 1;
    const places: PlaceStats[] = sites.places.map((place) => ({
      place,
      // Every place has codes of one group today. Should a refresh mix them, the latest code decides.
      group: groupOfState(place.codes[place.codes.length - 1].state),
      rows: [],
      launches: new Uint32Array(span),
      failures: new Uint32Array(span),
    }));
    for (const rec of launches.launches) {
      const stats = places[rec[F.place]];
      const index = yearOf(rec) - FIRST_YEAR;
      if (!stats || index < 0 || index >= span) continue;
      stats.rows.push(rec);
      if (isLaunch(rec)) stats.launches[index] += 1;
      if (isFailure(rec)) stats.failures[index] += 1;
    }
    for (const stats of places) {
      for (let i = 1; i < span; i++) {
        stats.launches[i] += stats.launches[i - 1];
        stats.failures[i] += stats.failures[i - 1];
      }
    }
    model = { meta: launches.meta, sites, places };
    models.set(launches, model);
  }
  return model;
}

/** The years a view state covers: one year, or 1957 to that year. */
interface Period {
  from: number;
  to: number;
}

const periodOf = (year: number, cumulative: boolean): Period => ({ from: cumulative ? FIRST_YEAR : year, to: year });

function countIn(totals: Uint32Array, period: Period): number {
  const before = period.from > FIRST_YEAR ? totals[period.from - 1 - FIRST_YEAR] : 0;
  return totals[period.to - FIRST_YEAR] - before;
}

const inPeriod = (rec: LaunchRecord, period: Period) => yearOf(rec) >= period.from && yearOf(rec) <= period.to;

// ── Text helpers ─────────────────────────────────────────────────────────────

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;

/**
 * `1957 Oct 4 1928:34` -> `4 Oct 1957`. GCAT's `?` doubts the last field given, so it is kept
 * only when that field is the day (`2021 Jul 27?`), not when it is the time of day.
 */
function formatDate(vague: string): string {
  const fields = vague.replace(/\?$/, '').split(' ');
  const doubt = vague.endsWith('?') && fields.length <= 3 ? '?' : '';
  const [year, month, day] = fields;
  return `${[day, month, year].filter(Boolean).join(' ')}${doubt}`;
}

function periodLabel(period: Period): string {
  const end = period.to === LAST_YEAR ? `${LAST_YEAR} (to ${LATEST_LAUNCH_SHORT})` : String(period.to);
  return period.from === period.to ? end : `${period.from}–${end}`;
}

const MODE_LABEL: Record<Mode, string> = {
  land: 'land site',
  sea: 'sea launch area',
  air: 'air launch drop zone',
};

/**
 * `Falcon 9 ×74 · Atlas V 551 ×4 · 2 more`, most frequent first. Codes are counted under the
 * name they resolve to, since GCAT has several codes for one agency (Sea Launch is SEALC and SEALP).
 */
function tally(values: string[], shown: number, nameOf: (value: string) => string = (v) => v): string {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (!value) continue;
    const name = nameOf(value);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  const parts = sorted.slice(0, shown).map(([name, n]) => (n > 1 ? `${name} ×${fmt(n)}` : name));
  if (sorted.length > shown) parts.push(`${sorted.length - shown} more`);
  return parts.join(' · ');
}

function describeRow(rec: LaunchRecord): string {
  const flight = rec[F.flight] ? ` (${rec[F.flight]})` : '';
  return `${formatDate(rec[F.date])} ${rec[F.vehicle]}${flight}`;
}

// ── GeoJSON builder ──────────────────────────────────────────────────────────

const MIN_RADIUS = 3.5;

/**
 * Pixels of radius per square root of a count, at zoom 3. Area is proportional to the count.
 * A year and the running total differ twentyfold, and failures are a fifteenth of launches,
 * so each of the four readings has its own scale.
 */
function radiusScale(state: ViewState): number {
  if (state.failuresOnly) return state.cumulative ? 3 : 6;
  return state.cumulative ? 1 : 2.8;
}

const radiusFor = (count: number, scale: number) => Math.max(MIN_RADIUS, scale * Math.sqrt(count));

function buildFrame(m: Model, state: ViewState, year: number): FeatureCollection {
  const period = periodOf(year, state.cumulative);
  const scale = radiusScale(state);
  const features: Feature[] = [];
  m.places.forEach((stats, id) => {
    if (state.group !== 'all' && stats.group.key !== state.group) return;
    const launches = countIn(stats.launches, period);
    const failures = countIn(stats.failures, period);
    const value = state.failuresOnly ? failures : launches;
    if (value <= 0) return;
    const { place } = stats;
    const kind = place.mode === 'sea' ? ' · sea launch' : place.mode === 'air' ? ' · air launch' : '';
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [place.lon, place.lat] },
      properties: {
        id,
        value,
        failures,
        r: radiusFor(value, scale),
        rf: failures > 0 ? radiusFor(failures, scale) : 0,
        color: stats.group.color,
        mode: place.mode,
        label: `${place.name}${kind}\n${fmt(value)}${state.failuresOnly ? ' failed' : ''}`,
      },
    });
  });
  return { type: 'FeatureCollection', features };
}

// ── Paint helpers ────────────────────────────────────────────────────────────

/** A radius property scaled with the zoom, so bubbles 15 km apart separate as the camera closes in. */
function zoomedRadius(prop: 'r' | 'rf', grow = 0): ExpressionSpecification {
  const at = (k: number): ExpressionSpecification => ['+', grow, ['*', k, ['get', prop]]];
  return ['interpolate', ['linear'], ['zoom'], 1, at(0.85), 3, at(1), 6, at(1.5), 9, at(2.2)];
}

/**
 * The size of a big bubble's core: a blank square as wide as the bubble's radius, at its
 * centre. It takes part in label placement, so no label is put over the middle of a big
 * bubble, where it would read as that bubble's own.
 */
const CORE_SIZE: ExpressionSpecification = (() => {
  const at = (k: number): ExpressionSpecification => ['*', k / CORE_PX, ['get', 'r']];
  return ['interpolate', ['linear'], ['zoom'], 1, at(0.85), 3, at(1), 6, at(1.5), 9, at(2.2)];
})();

/** How far below (or beside) its bubble a label sits, in ems: the bubble's radius over the text size. */
const LABEL_OFFSET: ExpressionSpecification = (() => {
  const at = (k: number): ExpressionSpecification => ['+', 0.35, ['*', k, ['get', 'r']]];
  return ['interpolate', ['linear'], ['zoom'], 1, at(0.085), 3, at(0.091), 6, at(0.12), 9, at(0.163)];
})();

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

/** True when the basemap's background is a light colour, so labels need dark ink. */
function basemapIsLight(map: MapLibreMap): boolean {
  for (const layer of map.getStyle()?.layers ?? []) {
    if (layer.type !== 'background') continue;
    const color: unknown = layer.paint?.['background-color'];
    const rgb = typeof color === 'string' ? /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color) : null;
    if (!rgb) return false;
    const [r, g, b] = rgb.slice(1).map((hex) => parseInt(hex, 16));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140;
  }
  return false;
}

/** A white shape with a dark outline, drawn at twice its display size. Corners are fractions of the box. */
function shapeIcon(corners: [number, number][]): ImageData | null {
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.beginPath();
  corners.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * size, y * size) : ctx.lineTo(x * size, y * size)));
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 5;
  ctx.strokeStyle = RING_CASING;
  ctx.stroke();
  ctx.fillStyle = RING;
  ctx.fill();
  return ctx.getImageData(0, 0, size, size);
}

const DIAMOND: [number, number][] = [[0.5, 0.12], [0.88, 0.5], [0.5, 0.88], [0.12, 0.5]];
const TRIANGLE: [number, number][] = [[0.5, 0.14], [0.88, 0.84], [0.12, 0.84]];

// ── Inspector ────────────────────────────────────────────────────────────────

function describePlace(m: Model, id: number, state: ViewState, year: number): SelectedFeature | null {
  const stats = m.places[id];
  if (!stats) return null;
  const { place } = stats;
  const { sites } = m;
  const period = periodOf(year, state.cumulative);
  const rows = stats.rows.filter((rec) => inPeriod(rec, period));
  const launches = rows.filter(isLaunch);
  const failures = rows.filter(isFailure);
  const padEvents = rows.filter((rec) => !isLaunch(rec));
  const when = periodLabel(period);

  const properties: Record<string, string | number> = {};
  if (launches.length) {
    const failed = failures.length ? ` (${fmt(failures.length)} failed)` : '';
    properties[`Launches ${when}`] = `${fmt(launches.length)}${failed}`;
    properties['Rockets'] = tally(launches.map((rec) => rec[F.vehicle]), 4);
    const agencyName = (code: string) =>
      code
        .split('/')
        .map((part) => sites.agencies[known(part)]?.name ?? part)
        .join(' / ');
    properties['Launch agency'] = tally(launches.map((rec) => rec[F.agency]), 3, agencyName);
    if (place.mode === 'air') {
      properties['Carrier aircraft'] = tally(
        launches.map((rec) => rec[F.platform]),
        3,
        (code) => sites.platforms[known(code)]?.name ?? code
      );
      properties['Aircraft took off from'] = tally(
        launches.map((rec) => rec[F.runway]),
        4,
        (code) => sites.runways[known(code)]?.long ?? code
      );
    } else if (place.mode === 'sea') {
      properties['Launched from'] = tally(
        launches.map((rec) => rec[F.platform]),
        3,
        (code) => `${sites.platforms[known(code)]?.name ?? known(code)}${code.endsWith('?') ? '?' : ''}`
      );
    } else {
      const pads = tally(launches.map((rec) => rec[F.pad]), 4);
      if (pads) properties['Pads'] = pads;
    }
    properties['First'] = describeRow(launches[0]);
    if (launches.length > 1) properties['Latest'] = describeRow(launches[launches.length - 1]);
    if (failures.length) {
      const recent = failures.slice(-3).reverse().map(describeRow).join(' · ');
      properties[failures.length > 3 ? 'Latest failures' : 'Failed'] = recent;
    }
  } else {
    properties[`Launches ${when}`] = 'None';
  }
  if (padEvents.length) {
    properties['No launch (not counted)'] = padEvents
      .map((rec) => `${describeRow(rec)}: ${rec[F.code][1] === 'E' ? 'pad explosion' : 'pad abort'}`)
      .join(' · ');
  }

  // Each GCAT site code merged into this place: the years the launch list uses it, and its launches in the period.
  properties['GCAT site codes'] = place.codes
    .map((code) => {
      const under = (rec: LaunchRecord) => known(rec[F.site]) === code.code;
      const ever = stats.rows.filter(under);
      const firstYear = yearOf(ever[0]);
      const lastYear = yearOf(ever[ever.length - 1]);
      const years = firstYear === lastYear ? String(firstYear) : `${firstYear}–${lastYear}`;
      return `${code.code}, used ${years}: ${fmt(launches.filter(under).length)}`;
    })
    .join(' · ');
  properties['GCAT site name'] = place.codes[place.codes.length - 1].name;
  const stateCodes = [...new Set(place.codes.map((code) => code.state))];
  properties['State (GCAT StateCode)'] = stateCodes
    .map((code) => `${sites.states[code]?.name ?? code} (${code})`)
    .join(', then ');
  const operators = [...new Set(place.codes.map((code) => code.operator).filter(Boolean))];
  if (operators.length) properties['Site operator (GCAT)'] = operators.join(', then ');
  const lat = `${Math.abs(place.lat).toFixed(4)}°${place.lat >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(place.lon).toFixed(4)}°${place.lon >= 0 ? 'E' : 'W'}`;
  properties['Position'] = `${lat} ${lon}, to within ${place.error}°`;

  const all = stats.rows.filter(isLaunch);
  if (all.length !== launches.length) {
    const firstYear = yearOf(all[0]);
    const lastYear = yearOf(all[all.length - 1]);
    const span = firstYear === lastYear ? String(firstYear) : `${firstYear}–${lastYear}`;
    properties['All years'] = `${plural(all.length, 'launch', 'launches')}, ${span}`;
  }

  const version = m.meta.release ? ` Release ${m.meta.release}, launch list updated ${m.meta.launchListUpdated}.` : '';
  return {
    title: place.name,
    subtitle: `${when} · ${MODE_LABEL[place.mode]} · ${stats.group.label}`,
    properties,
    citation: `${m.meta.citation}.${version} Licence: ${m.meta.licence}.`,
    url: m.meta.launchListUrl,
  };
}

// ── View ─────────────────────────────────────────────────────────────────────

/** A bookmark's controls: every control is set, so the bookmark shows the same map whatever came before. */
const showing = (year: number, cumulative: boolean): ControlValues => ({
  year,
  cumulative,
  state: 'all',
  failuresOnly: false,
  autoplay: false,
});

export default defineView({
  id: 'orbital-launches',
  category: 'space',
  order: 42,
  title: 'Every Orbital Launch Since Sputnik',
  shortTitle: 'Orbital Launches',
  badge: 'GCAT',
  subtitle:
    '7,217 orbital launches, 508 of them failures, from 53 places between 4 Oct 1957 and 1 Dec 2026. Play the years: in 1982 the Soviet Union made 108 of the world’s 129 launches; in 2025 the world made 324, and 162 of them were one rocket type, the Falcon 9.',
  tags: ['space', 'rockets', 'launches', 'spaceports', 'history', 'time-series'],
  source: {
    label:
      'data from GCAT (J. McDowell, planet4589.org/space/gcat) — General Catalog of Artificial Space Objects, Release 1.8.9, data update 2 Dec 2026. Licence: CC BY 4.0.',
    url: 'https://planet4589.org/space/gcat/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [-98, 33], zoom: 2.3, pitch: 0 },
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
      format: (v) => (v === LAST_YEAR ? `${v} (to ${LATEST_LAUNCH_SHORT})` : String(v)),
    },
    {
      id: 'cumulative',
      type: 'toggle',
      label: 'Running total since 1957',
      defaultValue: false,
    },
    {
      id: 'state',
      type: 'select',
      label: 'State responsible for the site',
      options: [
        { value: 'all', label: 'All states' },
        ...STATE_GROUPS.map((g) => ({ value: g.key, label: g.label })),
      ],
      defaultValue: 'all',
    },
    {
      id: 'failuresOnly',
      type: 'toggle',
      label: 'Failures only',
      defaultValue: false,
    },
    {
      id: 'autoplay',
      type: 'toggle',
      label: 'Play the years',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Bubble area = launches from a site · colour = state responsible for it',
    stops: [
      ...STATE_GROUPS.map((g) => ({
        color: g.color,
        label:
          g.key === 'su-ru'
            ? 'Soviet Union and Russia'
            : g.key === 'guf'
              ? 'French Guiana (Kourou)'
              : g.key === 'other'
                ? 'Other states (13, from Kiribati with 36 launches to the United Kingdom with 1)'
                : g.label,
      })),
      {
        color: `radial-gradient(circle, transparent 0 2.4px, var(--fg) 3px)`,
        label: 'White ring: failed launches, on the bubble’s own scale (508 of the 7,217)',
      },
      {
        color: 'transparent',
        label: '◆ Sea launch (70), drawn at the launch area of its ship, barge or submarine',
      },
      {
        color: 'transparent',
        label:
          '▲ Air launch (57), drawn at the drop zone and not at the runway. GCAT places the Pacific and Atlantic drop zones only to within 3° and 2°',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Colour is the operating state: the one GCAT holds responsible for the site (its StateCode), not the territory and not the rocket’s owner. Baikonur counts as Soviet, then Russian, never as Kazakhstan; Kourou as French Guiana, not France; Hammaguir as Algeria, though France ran it; the Sea Launch platform as Kiribati.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'GCAT site codes that share coordinates are one bubble: Plesetsk is NIIP-53, GNIIPV and GIK-1. Sites it places apart stay apart: Cape Canaveral and Kennedy, the two bases at Vandenberg.',
      },
      {
        color: 'var(--fg-muted)',
        label: `2026 is a partial year: the latest launch in the file is ${LATEST_LAUNCH}, the 281st of the year. A year and the running total are drawn on different scales.`,
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Not counted: 11 pad explosions and 6 pad aborts that GCAT lists but marks as no launch. A click on the site lists them.',
      },
      {
        color: 'var(--fg-muted)',
        label: 'data from GCAT (J. McDowell, planet4589.org/space/gcat), CC BY 4.0',
      },
    ],
  },
  // Each bookmark sets the year and the running-total toggle its figures belong to.
  bookmarks: [
    {
      label: 'Plesetsk — the busiest site in history',
      description:
        '1,685 launches from the Russian north since 1966 under three successive GCAT codes, 67 of them failures. Its peak was 70 in 1977; in 2025 it made 9.',
      camera: { center: [40.5, 62.9], zoom: 3.4, pitch: 0 },
      controls: showing(2026, true),
    },
    {
      label: 'Baikonur — from Sputnik to today',
      description:
        '1,495 launches since Sputnik on 4 Oct 1957, and 123 failures, the most of any site. GCAT spells it Baykonur and counts it as Soviet, then Russian, though it stands in Kazakhstan.',
      camera: { center: [63, 46], zoom: 3.4, pitch: 0 },
      controls: showing(2026, true),
    },
    {
      label: 'Cape Canaveral and Kennedy, 2025',
      description:
        '81 launches from Cape Canaveral and 24 from Kennedy, 18 km apart on the map: 105 of the world’s 324 in 2025. 74 of the Cape’s left one pad, LC40.',
      camera: { center: [-80.57, 28.54], zoom: 8.7, pitch: 0 },
      controls: showing(2025, false),
    },
    {
      label: 'Mahia Peninsula, New Zealand',
      description:
        '87 launches since 2017, every one an Electron, 4 of them failures. Counted by the state responsible for the site, only the Soviet Union and Russia, the United States, China, French Guiana, Japan and India have more.',
      camera: { center: [177.87, -39.26], zoom: 4.2, pitch: 0 },
      controls: showing(2026, true),
    },
    {
      label: 'Hammaguir, Algeria, 1965–1967',
      description:
        'Four Diamant A launches from a French range in the Sahara, all successful: one in 1965, one in 1966 and two in February 1967. The map shows the running total at the end of 1967.',
      camera: { center: [-3.08, 30.89], zoom: 4.2, pitch: 0 },
      controls: showing(1967, true),
    },
    {
      label: 'Andøya, Norway, 2025–2026',
      description:
        'Two orbital attempts by Isar’s Spectrum from 69.3°N: a failure on 30 Mar 2025 and a success on 5 Sep 2026.',
      camera: { center: [16.02, 69.29], zoom: 4.4, pitch: 0 },
      controls: showing(2026, true),
    },
  ],
  async mount(map, controls, onSelect, onStatus, setControls) {
    onStatus('Loading GCAT’s orbital launch list…');
    const [launchesFile, sitesFile] = await Promise.all([
      fetchCachedJson<LaunchesFile>(dataUrl('orbital-launches.json')),
      fetchCachedJson<SitesFile>(dataUrl('orbital-launch-sites.json')),
    ]);
    if (!map.getStyle()) {
      return { cleanup() {} };
    }
    const model = getModel(launchesFile, sitesFile);

    let state = readState(controls);
    // The year drawn. While the years play the slider follows it, so a remount (a basemap
    // switch) carries on from the slider's year.
    let playhead = state.year;
    let selected = -1;
    let shownStatus = '';
    let timerId: number | null = null;

    const removeAll = () => {
      for (const id of ALL_LAYERS) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      if (map.getSource(SRC)) map.removeSource(SRC);
      for (const id of [SEA_ICON, AIR_ICON, CORE_ICON]) {
        if (map.hasImage(id)) map.removeImage(id);
      }
    };
    removeAll();

    map.addSource(SRC, { type: 'geojson', data: buildFrame(model, state, playhead) });

    map.addLayer({
      id: BUBBLE_LAYER,
      type: 'circle',
      source: SRC,
      layout: { 'circle-sort-key': ['-', 0, ['get', 'value']] },
      paint: {
        'circle-radius': zoomedRadius('r'),
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.5,
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 1.3,
      },
    });
    // Failures: a white ring inside the bubble, its area to the bubble's as failures are to launches.
    map.addLayer({
      id: FAIL_CASING_LAYER,
      type: 'circle',
      source: SRC,
      filter: ['>', ['get', 'failures'], 0],
      paint: {
        'circle-radius': zoomedRadius('rf'),
        'circle-opacity': 0,
        'circle-stroke-color': RING_CASING,
        'circle-stroke-width': 3,
        'circle-stroke-opacity': 0.45,
      },
    });
    map.addLayer({
      id: FAIL_LAYER,
      type: 'circle',
      source: SRC,
      filter: ['>', ['get', 'failures'], 0],
      paint: {
        'circle-radius': zoomedRadius('rf'),
        'circle-opacity': 0,
        'circle-stroke-color': RING,
        'circle-stroke-width': 1.4,
      },
    });
    map.addLayer({
      id: SELECTED_LAYER,
      type: 'circle',
      source: SRC,
      filter: ['==', ['get', 'id'], selected],
      paint: {
        'circle-radius': zoomedRadius('r', 3),
        'circle-opacity': 0,
        'circle-stroke-color': RING,
        'circle-stroke-width': 2,
      },
    });

    // Sea and air launches carry a shape, which needs no glyphs and so shows on every basemap.
    const seaIcon = shapeIcon(DIAMOND);
    const airIcon = shapeIcon(TRIANGLE);
    if (seaIcon && airIcon) {
      map.addImage(SEA_ICON, seaIcon, { pixelRatio: 2 });
      map.addImage(AIR_ICON, airIcon, { pixelRatio: 2 });
      map.addLayer({
        id: ICON_LAYER,
        type: 'symbol',
        source: SRC,
        filter: ['!=', ['get', 'mode'], 'land'],
        layout: {
          'icon-image': ['match', ['get', 'mode'], 'sea', SEA_ICON, AIR_ICON],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 1, 0.75, 5, 1.1],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      });
    }

    // Raster basemaps carry no glyphs, and a text layer without them is a style error.
    const font = basemapFont(map);
    if (font) {
      const light = basemapIsLight(map);
      map.addLayer({
        id: LABEL_LAYER,
        type: 'symbol',
        source: SRC,
        layout: {
          'text-field': ['get', 'label'],
          'text-font': font,
          'text-size': ['interpolate', ['linear'], ['zoom'], 1, 10, 3, 11, 6, 12.5, 9, 13.5],
          'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
          'text-radial-offset': LABEL_OFFSET,
          'text-justify': 'auto',
          'text-max-width': 12,
          'text-line-height': 1.15,
          'symbol-sort-key': ['-', 0, ['get', 'value']],
        },
        paint: {
          'text-color': light ? '#0f172a' : '#f8fafc',
          'text-halo-color': light ? '#ffffff' : '#0b1220',
          'text-halo-width': 1.4,
        },
      });
      // Above the labels, so the cores are placed first and the labels around them. A small
      // place inside a big bubble (GNIIP inside Plesetsk) gets its label once the camera is
      // close enough for the label to sit clear of the core.
      map.addImage(CORE_ICON, new ImageData(CORE_PX, CORE_PX));
      map.addLayer({
        id: CORE_LAYER,
        type: 'symbol',
        source: SRC,
        filter: ['>=', ['get', 'r'], CORE_MIN_R],
        layout: {
          'icon-image': CORE_ICON,
          'icon-size': CORE_SIZE,
          'icon-padding': 0,
          'icon-allow-overlap': true,
        },
      });
    }

    const reportStatus = () => {
      const period = periodOf(playhead, state.cumulative);
      let launches = 0;
      let shownLaunches = 0;
      let shownFailures = 0;
      let shownPlaces = 0;
      for (const stats of model.places) {
        const n = countIn(stats.launches, period);
        const f = countIn(stats.failures, period);
        launches += n;
        if (state.group !== 'all' && stats.group.key !== state.group) continue;
        shownLaunches += n;
        shownFailures += f;
        if ((state.failuresOnly ? f : n) > 0) shownPlaces += 1;
      }
      const group = STATE_GROUPS.find((g) => g.key === state.group);
      const scope = group ? `${group.label}: ` : '';
      const share = group ? ` of the world’s ${fmt(launches)}` : '';
      const places = plural(shownPlaces, 'place', 'places');
      const rate = shownLaunches ? ` (${((shownFailures / shownLaunches) * 100).toFixed(1)} %)` : '';
      const counts = state.failuresOnly
        ? `${scope}${plural(shownFailures, 'failure', 'failures')}${rate} in ${plural(shownLaunches, 'launch', 'launches')}${share}, at ${places}`
        : `${scope}${plural(shownLaunches, 'launch', 'launches')}${share} from ${places}, ${fmt(shownFailures)} failed${rate}`;
      const playing = state.autoplay ? ' · playing' : '';
      const status = `${periodLabel(period)} · ${counts}${playing} · click a bubble`;
      if (status !== shownStatus) {
        shownStatus = status;
        onStatus(status);
      }
    };

    const render = () => {
      (map.getSource(SRC) as GeoJSONSource | undefined)?.setData(buildFrame(model, state, playhead));
      reportStatus();
      // Keep an open inspector on the same place, in the year now shown.
      if (selected >= 0) onSelect(describePlace(model, selected, state, playhead));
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
        playhead = playhead >= LAST_YEAR ? FIRST_YEAR : playhead + 1;
        // The slider follows. `update` then gets the year already drawn and changes nothing.
        setControls({ year: playhead });
        render();
      }, PLAY_TICK_MS);
    };

    reportStatus();
    if (state.autoplay) startTimer();

    const select = (id: number) => {
      selected = id;
      if (map.getLayer(SELECTED_LAYER)) map.setFilter(SELECTED_LAYER, ['==', ['get', 'id'], id]);
      onSelect(id >= 0 ? describePlace(model, id, state, playhead) : null);
    };

    const onClick = (e: MapMouseEvent) => {
      // A click in the space around the globe resolves to the horizon, where a query would pick up
      // whatever sits on the limb. Such a point does not project back to where the pointer is.
      const back = map.project(e.lngLat);
      const offGlobe = Math.hypot(back.x - e.point.x, back.y - e.point.y) > 2;
      const box: [PointLike, PointLike] = [
        [e.point.x - 4, e.point.y - 4],
        [e.point.x + 4, e.point.y + 4],
      ];
      const hits = offGlobe || !map.getLayer(BUBBLE_LAYER) ? [] : map.queryRenderedFeatures(box, { layers: [BUBBLE_LAYER] });
      // Bubbles nest: Kennedy sits inside Cape Canaveral at world zoom, an air launch inside its
      // land site. The nearest centre wins, and among centres within 2 px the smallest bubble.
      let best = -1;
      let bestDistance = Infinity;
      let bestValue = Infinity;
      for (const hit of hits) {
        const id = Number(hit.properties?.id);
        const stats = model.places[id];
        if (!stats) continue;
        const p = map.project([stats.place.lon, stats.place.lat]);
        const distance = Math.hypot(p.x - e.point.x, p.y - e.point.y);
        const value = Number(hit.properties?.value);
        if (distance < bestDistance - 2 || (Math.abs(distance - bestDistance) <= 2 && value < bestValue)) {
          best = id;
          bestDistance = Math.min(distance, bestDistance);
          bestValue = value;
        }
      }
      // A click on open map drops the selection, so a later year change does not reopen the inspector.
      if (best >= 0 || selected >= 0) select(best);
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', onClick);
    map.on('mouseenter', BUBBLE_LAYER, onEnter);
    map.on('mouseleave', BUBBLE_LAYER, onLeave);

    return {
      update(next) {
        const previous = state;
        state = readState(next);
        // The map shows the slider's year. While the years play that is the year the timer
        // put there, unless the visitor or a bookmark moved the slider: then theirs wins and
        // the years play on from it.
        playhead = state.year;
        if (state.autoplay !== previous.autoplay) {
          if (state.autoplay) startTimer();
          else stopTimer();
        }
        // A place the state filter has hidden cannot stay selected.
        if (selected >= 0 && state.group !== 'all' && model.places[selected]?.group.key !== state.group) {
          selected = -1;
          if (map.getLayer(SELECTED_LAYER)) map.setFilter(SELECTED_LAYER, ['==', ['get', 'id'], -1]);
          onSelect(null);
        }
        render();
      },
      cleanup() {
        stopTimer();
        map.off('click', onClick);
        map.off('mouseenter', BUBBLE_LAYER, onEnter);
        map.off('mouseleave', BUBBLE_LAYER, onLeave);
        map.getCanvas().style.cursor = '';
        removeAll();
      },
    };
  },
});
