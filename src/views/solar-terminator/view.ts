import type { Feature, FeatureCollection, MultiLineString, Point, Polygon } from 'geojson';
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
import { defineView } from '../../lib/view-types';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const MAX_LAT = 89.85;

const BANDS_SRC_ID = 'solar-bands-src';
const GOLDEN_SRC_ID = 'solar-golden-src';
const TERMINATOR_SRC_ID = 'solar-terminator-src';
const MARKERS_SRC_ID = 'solar-markers-src';

const CIVIL_LAYER_ID = 'solar-civil-fill';
const NAUTICAL_LAYER_ID = 'solar-nautical-fill';
const ASTRO_LAYER_ID = 'solar-astro-fill';
const NIGHT_LAYER_ID = 'solar-night-fill';
const GOLDEN_FILL_LAYER_ID = 'solar-golden-fill';
const TERMINATOR_GLOW_LAYER_ID = 'solar-terminator-glow';
const TERMINATOR_LINE_LAYER_ID = 'solar-terminator-line';
const MARKER_HALO_LAYER_ID = 'solar-marker-halo';
const MARKER_CORE_LAYER_ID = 'solar-marker-core';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function currentDayOfYear(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const now = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.max(1, Math.min(365, Math.floor((now - start) / 86_400_000)));
}

function currentUtcHour(date: Date): number {
  const hrs = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  return Math.round(hrs * 4) / 4;
}

function formatUtcHour(hour: number): string {
  const wrapped = ((hour % 24) + 24) % 24;
  const h = Math.floor(wrapped);
  const m = Math.round((wrapped - h) * 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} UTC`;
}

function formatDayOfYear(doy: number): string {
  const d = Math.max(1, Math.min(365, Math.round(doy)));
  let rem = d;
  let mIdx = 0;
  while (mIdx < 11 && rem > MONTH_DAYS[mIdx]) {
    rem -= MONTH_DAYS[mIdx];
    mIdx += 1;
  }
  const base = `${MONTH_NAMES[mIdx]} ${rem}`;
  if (d >= 78 && d <= 81) return `${base} (Equinox)`;
  if (d >= 171 && d <= 173) return `${base} (Solstice)`;
  if (d >= 264 && d <= 267) return `${base} (Equinox)`;
  if (d >= 354 && d <= 356) return `${base} (Solstice)`;
  return base;
}

function wrapLon(lon: number): number {
  let l = ((lon + 180) % 360 + 360) % 360 - 180;
  if (l === -180 && lon > 0) l = 180;
  return l;
}

interface SolarState {
  dayOfYear: number;
  utcHour: number;
  declinationDeg: number;
  eqTimeMin: number;
  subsolarLon: number;
  subsolarLat: number;
  midnightLon: number;
  midnightLat: number;
}

/**
 * Spencer (1971) / NOAA solar astronomy approximation for solar declination,
 * equation of time, and exact subsolar point [lon, lat].
 */
function computeSolarState(dayOfYear: number, utcHour: number): SolarState {
  const gamma = (2 * Math.PI / 365) * (dayOfYear - 1 + (utcHour - 12) / 24);
  const eqTimeMin =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const declRad =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const declinationDeg = declRad * RAD;
  // At 12:00 UTC (adjusted by equation of time), subsolar longitude is 0°
  const subsolarLon = wrapLon((12 - utcHour - eqTimeMin / 60) * 15);
  const subsolarLat = declinationDeg;

  return {
    dayOfYear,
    utcHour,
    declinationDeg,
    eqTimeMin,
    subsolarLon,
    subsolarLat,
    midnightLon: wrapLon(subsolarLon + 180),
    midnightLat: -subsolarLat,
  };
}

/**
 * Solves for all latitude intervals in [-MAX_LAT, +MAX_LAT] where
 * A*sin(lat) + B*cos(lat) <= threshold (or >= threshold when invert=true).
 * Exact analytical root bracketing guarantees zero pole/antimeridian artifacts.
 */
function solveLatIntervals(
  A: number,
  B: number,
  threshold: number,
  mode: 'le' | 'between',
  upperThreshold?: number
): [number, number][] {
  const limitRad = MAX_LAT * DEG;
  const R = Math.hypot(A, B);

  const collectRoots = (c: number): number[] => {
    if (R < 1e-12 || Math.abs(c) >= R) return [];
    const phi = Math.atan2(B, A); // A*sin(lat) + B*cos(lat) = R*sin(lat + phi)
    const u = Math.asin(Math.max(-1, Math.min(1, c / R)));
    const candidates = [u - phi, Math.PI - u - phi];
    const out: number[] = [];
    for (const base of candidates) {
      for (let k = -2; k <= 2; k++) {
        const val = base + k * 2 * Math.PI;
        if (val > -limitRad + 1e-7 && val < limitRad - 1e-7) {
          out.push(val);
        }
      }
    }
    return out;
  };

  const cuts = [-limitRad, limitRad, ...collectRoots(threshold)];
  if (mode === 'between' && upperThreshold !== undefined) {
    cuts.push(...collectRoots(upperThreshold));
  }
  cuts.sort((x, y) => x - y);

  const intervals: [number, number][] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const lo = cuts[i];
    const hi = cuts[i + 1];
    if (hi - lo < 1e-6) continue;
    const mid = (lo + hi) * 0.5;
    const val = A * Math.sin(mid) + B * Math.cos(mid);
    const keep =
      mode === 'le'
        ? val <= threshold
        : val >= threshold && val <= (upperThreshold ?? 1);
    if (keep) {
      const loDeg = lo * RAD;
      const hiDeg = hi * RAD;
      if (intervals.length > 0 && Math.abs(intervals[intervals.length - 1][1] - loDeg) < 0.02) {
        intervals[intervals.length - 1][1] = hiDeg;
      } else {
        intervals.push([loDeg, hiDeg]);
      }
    }
  }
  return intervals;
}

/**
 * Builds antimeridian-safe GeoJSON Polygons for any solar altitude cap (alt <= thresholdDeg).
 * For thresholdDeg <= 0, each longitude has at most one contiguous interval [latLo, latHi].
 */
function buildNightCapPolygons(
  solar: SolarState,
  thresholdDeg: number,
  bandName: string,
  stepDeg = 2
): Feature<Polygon>[] {
  const A = Math.sin(solar.subsolarLat * DEG);
  const cosLatS = Math.cos(solar.subsolarLat * DEG);
  const threshold = Math.sin(thresholdDeg * DEG);

  type Slice = { lon: number; lo: number; hi: number };
  const runs: Slice[][] = [];
  let current: Slice[] = [];

  for (let lon = -180; lon <= 180; lon += stepDeg) {
    const B = cosLatS * Math.cos((lon - solar.subsolarLon) * DEG);
    const ivs = solveLatIntervals(A, B, threshold, 'le');
    if (ivs.length > 0) {
      current.push({ lon, lo: ivs[0][0], hi: ivs[0][1] });
    } else if (current.length > 0) {
      runs.push(current);
      current = [];
    }
  }
  if (current.length > 0) runs.push(current);

  const features: Feature<Polygon>[] = [];
  for (const run of runs) {
    if (run.length < 2) continue;
    const ring: [number, number][] = [];
    for (const s of run) ring.push([s.lon, Math.round(s.hi * 1000) / 1000]);
    for (let i = run.length - 1; i >= 0; i--) {
      ring.push([run[i].lon, Math.round(run[i].lo * 1000) / 1000]);
    }
    ring.push(ring[0]);
    features.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [ring] },
      properties: { band: bandName },
    });
  }
  return features;
}

/**
 * Builds antimeridian-safe Golden Hour Polygons covering -4° <= solarAltitude <= +6°.
 * Tracks up to two latitude branches per meridian cleanly so solstice polar circles
 * and equinox meridians render smoothly without antimeridian wrap artifacts.
 */
function buildGoldenHourPolygons(solar: SolarState, stepDeg = 2): FeatureCollection<Polygon> {
  const A = Math.sin(solar.subsolarLat * DEG);
  const cosLatS = Math.cos(solar.subsolarLat * DEG);
  const low = Math.sin(-4 * DEG);
  const high = Math.sin(6 * DEG);

  const features: Feature<Polygon>[] = [];
  let prevLon: number | null = null;
  let prevIntervals: [number, number][] = [];

  for (let lon = -180; lon <= 180; lon += stepDeg) {
    const B = cosLatS * Math.cos((lon - solar.subsolarLon) * DEG);
    const ivs = solveLatIntervals(A, B, low, 'between', high);

    if (prevLon !== null && prevIntervals.length > 0 && ivs.length > 0) {
      // Connect matching latitude intervals between adjacent meridians as clean quads
      for (const p of prevIntervals) {
        let best: [number, number] | null = null;
        let bestOverlap = -Infinity;
        for (const c of ivs) {
          const overlap = Math.min(p[1], c[1]) - Math.max(p[0], c[0]);
          const dist = -Math.abs((p[0] + p[1]) * 0.5 - (c[0] + c[1]) * 0.5);
          const score = overlap > -6 ? overlap : dist - 100;
          if (score > bestOverlap) {
            bestOverlap = score;
            best = c;
          }
        }
        if (best && bestOverlap > -18) {
          features.push({
            type: 'Feature',
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [prevLon, Math.round(p[1] * 1000) / 1000],
                  [lon, Math.round(best[1] * 1000) / 1000],
                  [lon, Math.round(best[0] * 1000) / 1000],
                  [prevLon, Math.round(p[0] * 1000) / 1000],
                  [prevLon, Math.round(p[1] * 1000) / 1000],
                ],
              ],
            },
            properties: { band: 'golden' },
          });
        }
      }
    }

    prevLon = lon;
    prevIntervals = ivs;
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Computes the exact 0° solar terminator great-circle arc split cleanly at +/-180°.
 */
function buildTerminatorLine(solar: SolarState, steps = 180): FeatureCollection<MultiLineString> {
  const latS = solar.subsolarLat * DEG;
  const lonS = solar.subsolarLon * DEG;

  // Orthonormal basis in plane perpendicular to subsolar unit vector
  const sx = Math.cos(latS) * Math.cos(lonS);
  const sy = Math.cos(latS) * Math.sin(lonS);
  const sz = Math.sin(latS);

  // Choose reference axis not parallel to subsolar vector
  const rx = Math.abs(sz) < 0.9 ? 0 : 1;
  const ry = 0;
  const rz = Math.abs(sz) < 0.9 ? 1 : 0;

  // u = normalize(r x s)
  let ux = ry * sz - rz * sy;
  let uy = rz * sx - rx * sz;
  let uz = rx * sy - ry * sx;
  const uLen = Math.hypot(ux, uy, uz);
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  // v = s x u
  const vx = sy * uz - sz * uy;
  const vy = sz * ux - sx * uz;
  const vz = sx * uy - sy * ux;

  const segments: [number, number][][] = [[]];
  let prevLon: number | null = null;
  let prevLat: number | null = null;

  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * 2 * Math.PI;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    const x = ct * ux + st * vx;
    const y = ct * uy + st * vy;
    const z = ct * uz + st * vz;

    const lat = Math.asin(Math.max(-1, Math.min(1, z))) * RAD;
    const lon = Math.atan2(y, x) * RAD;

    if (prevLon !== null && prevLat !== null && Math.abs(lon - prevLon) > 180) {
      const sign = prevLon > 0 ? 1 : -1;
      const edgeLon = sign * 180;
      const unwrapped = lon + sign * 360;
      const frac = (edgeLon - prevLon) / (unwrapped - prevLon);
      const crossLat = prevLat + frac * (lat - prevLat);
      segments[segments.length - 1].push([edgeLon, Math.round(crossLat * 1000) / 1000]);
      segments.push([[-edgeLon, Math.round(crossLat * 1000) / 1000]]);
    }

    segments[segments.length - 1].push([
      Math.round(lon * 1000) / 1000,
      Math.round(lat * 1000) / 1000,
    ]);
    prevLon = lon;
    prevLat = lat;
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'MultiLineString',
          coordinates: segments.filter((s) => s.length >= 2),
        },
        properties: { label: 'Solar Terminator (0°)' },
      },
    ],
  };
}

function buildMarkersGeoJSON(solar: SolarState): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [
            Math.round(solar.subsolarLon * 1000) / 1000,
            Math.round(solar.subsolarLat * 1000) / 1000,
          ],
        },
        properties: {
          kind: 'subsolar',
          color: '#fde047',
          halo: '#f59e0b',
        },
      },
      {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [
            Math.round(solar.midnightLon * 1000) / 1000,
            Math.round(solar.midnightLat * 1000) / 1000,
          ],
        },
        properties: {
          kind: 'midnight',
          color: '#818cf8',
          halo: '#4f46e5',
        },
      },
    ],
  };
}

function buildTwilightGeoJSON(solar: SolarState): FeatureCollection<Polygon> {
  return {
    type: 'FeatureCollection',
    features: [
      ...buildNightCapPolygons(solar, 0, 'civil'),
      ...buildNightCapPolygons(solar, -6, 'nautical'),
      ...buildNightCapPolygons(solar, -12, 'astronomical'),
      ...buildNightCapPolygons(solar, -18, 'night'),
    ],
  };
}

function compassDirection(azimuthDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((azimuthDeg % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}

function computeLocalSolarMetrics(latDeg: number, lonDeg: number, solar: SolarState) {
  const lat = latDeg * DEG;
  const decl = solar.declinationDeg * DEG;
  // Hour angle H = local solar longitude - subsolar longitude
  const H = (lonDeg - solar.subsolarLon) * DEG;

  const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
  const altRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const altDeg = altRad * RAD;

  // Solar azimuth clockwise from true North (0°=N, 90°=E, 180°=S, 270°=W)
  const y = -Math.sin(H) * Math.cos(decl);
  const x = Math.sin(decl) * Math.cos(lat) - Math.cos(decl) * Math.sin(lat) * Math.cos(H);
  const azDeg = ((Math.atan2(y, x) * RAD) + 360) % 360;

  let phase: string;
  if (altDeg > 6) phase = 'Daylight';
  else if (altDeg >= -4) phase = 'Golden Hour';
  else if (altDeg >= -6) phase = 'Civil Twilight';
  else if (altDeg >= -12) phase = 'Nautical Twilight';
  else if (altDeg >= -18) phase = 'Astronomical Twilight';
  else phase = 'Deep Night';

  // Local Solar Noon in UTC: when subsolarLon == lonDeg
  const solarNoonUtc = ((12 - lonDeg / 15 - solar.eqTimeMin / 60) % 24 + 24) % 24;

  // Day length estimate (standard -0.833° refraction + solar disk radius)
  const cosH0 =
    (Math.sin(-0.833 * DEG) - Math.sin(lat) * Math.sin(decl)) /
    Math.max(1e-9, Math.cos(lat) * Math.cos(decl));

  let dayLengthStr: string;
  if (cosH0 <= -1) {
    dayLengthStr = '24h 00m (Midnight Sun)';
  } else if (cosH0 >= 1) {
    dayLengthStr = '0h 00m (Polar Night)';
  } else {
    const dayHours = (2 * Math.acos(cosH0) * RAD) / 15;
    const h = Math.floor(dayHours);
    const m = Math.round((dayHours - h) * 60) % 60;
    dayLengthStr = `${h}h ${String(m).padStart(2, '0')}m`;
  }

  return {
    altDeg,
    azDeg,
    phase,
    solarNoonStr: formatUtcHour(solarNoonUtc),
    dayLengthStr,
  };
}

const initNow = new Date();
const defaultUtcHour = currentUtcHour(initNow);
const defaultDoy = currentDayOfYear(initNow);

export default defineView({
  id: 'solar-terminator',
  category: 'space',
  order: 20,
  title: 'Solar Terminator, Twilight & Golden Hour',
  shortTitle: 'Solar Terminator',
  badge: 'Solar Math',
  subtitle:
    'Live client-side spherical astronomy showing the day/night terminator, civil/nautical/astronomical twilight bands, golden hour front, and click-anywhere solar elevation.',
  tags: ['space', 'sun', 'terminator', 'twilight', 'golden-hour', 'astronomy'],
  source: {
    label: 'Client-Side Solar Ephemeris (Spencer / NOAA Equations)',
    url: 'https://gml.noaa.gov/grad/solcalc/solareqns.PDF',
  },
  stage: {
    basemap: 'satellite',
    projection: 'globe',
    terrain: false,
    camera: { center: [0, 20], zoom: 1.85, pitch: 12 },
  },
  controls: [
    {
      id: 'useLive',
      type: 'toggle',
      label: 'Live Real-Time UTC',
      defaultValue: true,
    },
    {
      id: 'utcHour',
      type: 'range',
      label: 'Scrub UTC Time',
      min: 0,
      max: 24,
      step: 0.25,
      defaultValue: defaultUtcHour,
      format: formatUtcHour,
    },
    {
      id: 'dayOfYear',
      type: 'range',
      label: 'Season / Day of Year',
      min: 1,
      max: 365,
      step: 1,
      defaultValue: defaultDoy,
      format: formatDayOfYear,
    },
    {
      id: 'showGoldenHour',
      type: 'toggle',
      label: 'Highlight Golden Hour Band',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Solar Elevation & Twilight Zones',
    gradient: 'linear-gradient(90deg, #020617, #1e3a8a, #f59e0b, #fde047)',
    stops: [
      { color: '#fde047', label: 'Subsolar High Noon (+90°)' },
      { color: '#f59e0b', label: 'Golden Hour (-4° to +6°)' },
      { color: '#3b82f6', label: 'Civil / Nautical Twilight (0° to -12°)' },
      { color: '#1e293b', label: 'Astronomical Twilight (-12° to -18°)' },
      { color: '#020617', label: 'Deep Night (< -18°)' },
    ],
  },
  bookmarks: [
    {
      label: 'Current Golden Hour Front',
      description: 'Live sunrise & sunset twilight arc sweeping across the globe right now',
      camera: { center: [wrapLon(computeSolarState(defaultDoy, defaultUtcHour).subsolarLon + 90), 22], zoom: 2.3, pitch: 16 },
    },
    {
      label: 'Midnight Sun (June Solstice — Svalbard)',
      description: 'Arctic Circle illuminated continuously around the summer solstice (scrub to Jun 21)',
      camera: { center: [16, 76], zoom: 2.8, pitch: 22 },
    },
    {
      label: 'Polar Night (December Solstice — Antarctica)',
      description: 'Antarctic Circle bathed in austral summer light while the Arctic enters polar night (scrub to Dec 21)',
      camera: { center: [0, -74], zoom: 2.4, pitch: 18 },
    },
    {
      label: 'Equinox Global Terminator',
      description: 'Pole-to-pole meridian terminator dividing Earth into equal 12-hour halves (scrub to Mar 20 / Sep 22)',
      camera: { center: [10, 12], zoom: 1.9, pitch: 10 },
    },
  ],
  mount(map, controls, onSelect, onStatus) {
    let liveMode = Boolean(controls.useLive ?? true);
    let lastUseLiveControl = liveMode;
    let lastUtcControl = Number(controls.utcHour ?? defaultUtcHour);
    let lastDoyControl = Number(controls.dayOfYear ?? defaultDoy);
    let timerId: number | null = null;

    const resolveSolar = (): SolarState => {
      if (liveMode) {
        const now = new Date();
        const doy = currentDayOfYear(now);
        const hr = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
        return computeSolarState(doy, hr);
      }
      return computeSolarState(lastDoyControl, lastUtcControl);
    };

    let currentSolar = resolveSolar();

    map.addSource(BANDS_SRC_ID, { type: 'geojson', data: buildTwilightGeoJSON(currentSolar) });
    map.addSource(GOLDEN_SRC_ID, { type: 'geojson', data: buildGoldenHourPolygons(currentSolar) });
    map.addSource(TERMINATOR_SRC_ID, { type: 'geojson', data: buildTerminatorLine(currentSolar) });
    map.addSource(MARKERS_SRC_ID, { type: 'geojson', data: buildMarkersGeoJSON(currentSolar) });

    // Concentric twilight shadow layers stacking naturally into Deep Night
    map.addLayer({
      id: CIVIL_LAYER_ID,
      type: 'fill',
      source: BANDS_SRC_ID,
      filter: ['==', ['get', 'band'], 'civil'],
      paint: {
        'fill-color': '#0f172a',
        'fill-opacity': 0.34,
      },
    });

    map.addLayer({
      id: NAUTICAL_LAYER_ID,
      type: 'fill',
      source: BANDS_SRC_ID,
      filter: ['==', ['get', 'band'], 'nautical'],
      paint: {
        'fill-color': '#0b132b',
        'fill-opacity': 0.32,
      },
    });

    map.addLayer({
      id: ASTRO_LAYER_ID,
      type: 'fill',
      source: BANDS_SRC_ID,
      filter: ['==', ['get', 'band'], 'astronomical'],
      paint: {
        'fill-color': '#050a1e',
        'fill-opacity': 0.32,
      },
    });

    map.addLayer({
      id: NIGHT_LAYER_ID,
      type: 'fill',
      source: BANDS_SRC_ID,
      filter: ['==', ['get', 'band'], 'night'],
      paint: {
        'fill-color': '#020617',
        'fill-opacity': 0.44,
      },
    });

    const showGolden = Boolean(controls.showGoldenHour ?? true);

    map.addLayer({
      id: GOLDEN_FILL_LAYER_ID,
      type: 'fill',
      source: GOLDEN_SRC_ID,
      layout: { visibility: showGolden ? 'visible' : 'none' },
      paint: {
        'fill-color': '#f59e0b',
        'fill-opacity': 0.28,
      },
    });

    map.addLayer({
      id: TERMINATOR_GLOW_LAYER_ID,
      type: 'line',
      source: TERMINATOR_SRC_ID,
      paint: {
        'line-color': '#f59e0b',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 8, 5, 14],
        'line-opacity': 0.32,
        'line-blur': 6,
      },
    });

    map.addLayer({
      id: TERMINATOR_LINE_LAYER_ID,
      type: 'line',
      source: TERMINATOR_SRC_ID,
      paint: {
        'line-color': '#fef08a',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.5, 5, 2.4],
        'line-opacity': 0.88,
      },
    });

    // Subsolar High Noon & Antipodal Solar Midnight markers (no text symbols needed on satellite basemap)
    map.addLayer({
      id: MARKER_HALO_LAYER_ID,
      type: 'circle',
      source: MARKERS_SRC_ID,
      paint: {
        'circle-radius': ['case', ['==', ['get', 'kind'], 'subsolar'], 22, 16],
        'circle-color': ['get', 'halo'],
        'circle-opacity': 0.34,
        'circle-blur': 0.8,
      },
    });

    map.addLayer({
      id: MARKER_CORE_LAYER_ID,
      type: 'circle',
      source: MARKERS_SRC_ID,
      paint: {
        'circle-radius': ['case', ['==', ['get', 'kind'], 'subsolar'], 7.5, 6],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.8,
      },
    });

    const updateStatus = (s: SolarState) => {
      const modeLabel = liveMode ? 'Live UTC' : 'Scrubbed Time';
      const declSign = s.declinationDeg >= 0 ? '+' : '';
      const subLat = `${Math.abs(s.subsolarLat).toFixed(1)}°${s.subsolarLat >= 0 ? 'N' : 'S'}`;
      const subLon = `${Math.abs(s.subsolarLon).toFixed(1)}°${s.subsolarLon >= 0 ? 'E' : 'W'}`;
      onStatus(
        `${modeLabel}: ${formatDayOfYear(s.dayOfYear)} ${formatUtcHour(s.utcHour)} • Subsolar ${subLat}, ${subLon} (δ ${declSign}${s.declinationDeg.toFixed(1)}°) — click anywhere on globe`
      );
    };

    const renderSolar = (s: SolarState) => {
      currentSolar = s;
      (map.getSource(BANDS_SRC_ID) as GeoJSONSource | undefined)?.setData(buildTwilightGeoJSON(s));
      (map.getSource(GOLDEN_SRC_ID) as GeoJSONSource | undefined)?.setData(
        buildGoldenHourPolygons(s)
      );
      (map.getSource(TERMINATOR_SRC_ID) as GeoJSONSource | undefined)?.setData(
        buildTerminatorLine(s)
      );
      (map.getSource(MARKERS_SRC_ID) as GeoJSONSource | undefined)?.setData(buildMarkersGeoJSON(s));
      updateStatus(s);
    };

    updateStatus(currentSolar);

    timerId = window.setInterval(() => {
      if (liveMode) {
        renderSolar(resolveSolar());
      }
    }, 15_000);

    const handleMapClick = (e: MapMouseEvent) => {
      const { lng, lat } = e.lngLat;
      const wrappedLng = wrapLon(lng);
      const metrics = computeLocalSolarMetrics(lat, wrappedLng, currentSolar);

      const latStr = `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}`;
      const lonStr = `${Math.abs(wrappedLng).toFixed(2)}° ${wrappedLng >= 0 ? 'E' : 'W'}`;
      const altSign = metrics.altDeg >= 0 ? '+' : '';

      // Detect if user clicked right near Subsolar or Midnight marker
      const distSub = Math.hypot(lat - currentSolar.subsolarLat, wrapLon(wrappedLng - currentSolar.subsolarLon));
      const distMid = Math.hypot(lat - currentSolar.midnightLat, wrapLon(wrappedLng - currentSolar.midnightLon));
      let title = `Local Solar Conditions — ${metrics.phase}`;
      if (distSub < 5) title = 'Subsolar Point (High Noon — Sun Directly Overhead)';
      else if (distMid < 5) title = 'Antipodal Solar Midnight Point';

      onSelect({
        title,
        subtitle: `${latStr}, ${lonStr} • ${formatDayOfYear(currentSolar.dayOfYear)} ${formatUtcHour(currentSolar.utcHour)}`,
        properties: {
          'Solar Altitude': `${altSign}${metrics.altDeg.toFixed(2)}°`,
          'Solar Azimuth': `${metrics.azDeg.toFixed(1)}° (${compassDirection(metrics.azDeg)})`,
          Phase: metrics.phase,
          'Local Solar Noon': metrics.solarNoonStr,
          'Day Length': metrics.dayLengthStr,
          'Solar Declination': `${currentSolar.declinationDeg >= 0 ? '+' : ''}${currentSolar.declinationDeg.toFixed(2)}°`,
        },
        citation: 'Computed live via Spencer / NOAA spherical solar ephemeris',
      });
    };

    map.on('click', handleMapClick);
    map.getCanvas().style.cursor = 'crosshair';

    return {
      update(next) {
        const nextLiveControl = Boolean(next.useLive ?? true);
        const nextUtc = Number(next.utcHour ?? defaultUtcHour);
        const nextDoy = Number(next.dayOfYear ?? defaultDoy);
        const nextShowGolden = Boolean(next.showGoldenHour ?? true);

        const slidersMoved = nextUtc !== lastUtcControl || nextDoy !== lastDoyControl;
        if (nextLiveControl !== lastUseLiveControl) {
          liveMode = nextLiveControl;
        } else if (slidersMoved) {
          // Immediately honor scrubbed sliders for responsive 60fps interaction
          liveMode = false;
        }

        lastUseLiveControl = nextLiveControl;
        lastUtcControl = nextUtc;
        lastDoyControl = nextDoy;

        if (map.getLayer(GOLDEN_FILL_LAYER_ID)) {
          map.setLayoutProperty(
            GOLDEN_FILL_LAYER_ID,
            'visibility',
            nextShowGolden ? 'visible' : 'none'
          );
        }

        renderSolar(resolveSolar());
      },
      cleanup() {
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
        map.off('click', handleMapClick);
        map.getCanvas().style.cursor = '';
        for (const id of [
          MARKER_CORE_LAYER_ID,
          MARKER_HALO_LAYER_ID,
          TERMINATOR_LINE_LAYER_ID,
          TERMINATOR_GLOW_LAYER_ID,
          GOLDEN_FILL_LAYER_ID,
          NIGHT_LAYER_ID,
          ASTRO_LAYER_ID,
          NAUTICAL_LAYER_ID,
          CIVIL_LAYER_ID,
        ]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const src of [MARKERS_SRC_ID, TERMINATOR_SRC_ID, GOLDEN_SRC_ID, BANDS_SRC_ID]) {
          if (map.getSource(src)) map.removeSource(src);
        }
      },
    };
  },
});
