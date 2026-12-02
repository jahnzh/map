import type { Feature, FeatureCollection, MultiLineString, Point } from 'geojson';
import type { FilterSpecification, GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import {
  degreesLat,
  degreesLong,
  eciToGeodetic,
  gstime,
  propagate,
  twoline2satrec,
  type SatRec,
} from 'satellite.js';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

type ConstellationGroup = 'stations' | 'gnss' | 'earth-observation' | 'starlink' | 'science';

interface SatelliteTleRecord {
  name: string;
  noradId: string;
  group: ConstellationGroup;
  tle1: string;
  tle2: string;
}

interface SatelliteCatalog {
  generatedAt: string;
  source: string;
  satellites: SatelliteTleRecord[];
}

interface CompiledSatellite {
  name: string;
  noradId: string;
  group: ConstellationGroup;
  groupLabel: string;
  color: string;
  satrec: SatRec;
}

const SAT_SRC_ID = 'live-satellites-src';
const TRACK_SRC_ID = 'live-satellite-tracks-src';
const TRACK_GLOW_LAYER_ID = 'live-sat-tracks-glow';
const TRACK_LINE_LAYER_ID = 'live-sat-tracks-line';
const SAT_GLOW_LAYER_ID = 'live-sat-glow';
const SAT_DOT_LAYER_ID = 'live-sat-dots';
const SAT_LABEL_LAYER_ID = 'live-sat-labels';

const GROUP_META: Record<ConstellationGroup, { label: string; color: string }> = {
  stations: { label: 'Space Stations', color: '#facc15' },
  gnss: { label: 'GPS / Galileo', color: '#38bdf8' },
  'earth-observation': { label: 'Earth Observation', color: '#34d399' },
  starlink: { label: 'Starlink', color: '#c084fc' },
  science: { label: 'Science', color: '#fb7185' },
};

let liveTleCache: { records: SatelliteTleRecord[]; isLive: boolean; fetchedAt: string } | null = null;

function parseTleText(text: string, group: ConstellationGroup, limit: number): SatelliteTleRecord[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: SatelliteTleRecord[] = [];
  for (let i = 0; i + 2 < lines.length; ) {
    const name = lines[i];
    const l1 = lines[i + 1];
    const l2 = lines[i + 2];
    if (l1.startsWith('1 ') && l2.startsWith('2 ')) {
      parsed.push({
        name: name.replace(/\s+/g, ' '),
        noradId: l1.slice(2, 7).trim(),
        group,
        tle1: l1,
        tle2: l2,
      });
      i += 3;
    } else {
      i += 1;
    }
  }
  if (parsed.length <= limit) return parsed;
  const step = Math.max(1, Math.floor(parsed.length / limit));
  const sampled: SatelliteTleRecord[] = [];
  for (let i = 0; i < parsed.length && sampled.length < limit; i += step) {
    sampled.push(parsed[i]);
  }
  return sampled;
}

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<string> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    window.clearTimeout(timer);
  }
}

async function loadSatelliteCatalog(): Promise<{
  records: SatelliteTleRecord[];
  isLive: boolean;
  fetchedAt: string;
}> {
  if (liveTleCache) return liveTleCache;

  const fallbackPromise = fetchCachedJson<SatelliteCatalog>(dataUrl('satellites-tle.json')).catch(
    (): SatelliteCatalog => ({ generatedAt: '', source: 'fallback', satellites: [] })
  );

  // Attempt live CelesTrak TLE refresh for key groups; seamlessly fall back to bundled snapshot
  const liveSpecs: { query: string; group: ConstellationGroup; limit: number }[] = [
    { query: 'GROUP=stations&FORMAT=tle', group: 'stations', limit: 16 },
    { query: 'GROUP=gps-ops&FORMAT=tle', group: 'gnss', limit: 32 },
    { query: 'GROUP=galileo&FORMAT=tle', group: 'gnss', limit: 32 },
    { query: 'GROUP=resource&FORMAT=tle', group: 'earth-observation', limit: 72 },
    { query: 'GROUP=science&FORMAT=tle', group: 'science', limit: 44 },
  ];

  const [fallback, liveResults] = await Promise.all([
    fallbackPromise,
    Promise.allSettled(
      liveSpecs.map(async (spec) => {
        const text = await fetchWithTimeout(
          `https://celestrak.org/NORAD/elements/gp.php?${spec.query}`,
          4500
        );
        return parseTleText(text, spec.group, spec.limit);
      })
    ),
  ]);

  const seen = new Set<string>();
  const merged: SatelliteTleRecord[] = [];
  let liveGroupsLoaded = 0;

  for (const r of liveResults) {
    if (r.status === 'fulfilled' && r.value.length > 0) {
      liveGroupsLoaded += 1;
      for (const sat of r.value) {
        if (!seen.has(sat.noradId)) {
          seen.add(sat.noradId);
          merged.push(sat);
        }
      }
    }
  }

  // Merge any groups not fetched live (e.g., Starlink sample or rate-limited groups) from snapshot
  for (const sat of fallback.satellites) {
    if (!seen.has(sat.noradId)) {
      seen.add(sat.noradId);
      merged.push(sat);
    }
  }

  const result = {
    records: merged,
    isLive: liveGroupsLoaded > 0,
    fetchedAt: liveGroupsLoaded > 0 ? new Date().toISOString() : fallback.generatedAt || 'snapshot',
  };
  liveTleCache = result;
  return result;
}

function compileSatellites(records: SatelliteTleRecord[]): CompiledSatellite[] {
  const compiled: CompiledSatellite[] = [];
  for (const rec of records) {
    try {
      const satrec = twoline2satrec(rec.tle1, rec.tle2);
      const meta = GROUP_META[rec.group] ?? GROUP_META.science;
      compiled.push({
        name: rec.name,
        noradId: rec.noradId,
        group: rec.group,
        groupLabel: meta.label,
        color: meta.color,
        satrec,
      });
    } catch {
      // Skip malformed TLE entries
    }
  }
  return compiled;
}

function propagateSingle(
  sat: CompiledSatellite,
  date: Date
): { lon: number; lat: number; altKm: number; speedKmS: number } | null {
  try {
    const pv = propagate(sat.satrec, date);
    if (!pv) return null;
    const gmst = gstime(date);
    const geo = eciToGeodetic(pv.position, gmst);
    const lon = degreesLong(geo.longitude);
    const lat = degreesLat(geo.latitude);
    const altKm = geo.height;
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(altKm)) return null;
    const v = pv.velocity;
    const speedKmS = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    return { lon, lat, altKm, speedKmS };
  } catch {
    return null;
  }
}

function buildSatellitesGeoJSON(sats: CompiledSatellite[], now: Date): FeatureCollection<Point> {
  const utc = now.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const features: Feature<Point>[] = [];
  for (const sat of sats) {
    const pos = propagateSingle(sat, now);
    if (!pos) continue;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [Math.round(pos.lon * 1000) / 1000, Math.round(pos.lat * 1000) / 1000],
      },
      properties: {
        name: sat.name,
        noradId: sat.noradId,
        group: sat.group,
        groupLabel: sat.groupLabel,
        color: sat.color,
        altKm: Math.round(pos.altKm * 10) / 10,
        speedKmS: Math.round(pos.speedKmS * 100) / 100,
        lat: Math.round(pos.lat * 1000) / 1000,
        lon: Math.round(pos.lon * 1000) / 1000,
        utc,
        isStation: sat.group === 'stations' ? 1 : 0,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Generates an antimeridian-split 95-minute orbital ground-track MultiLineString
 * (-20 min trailing wake through +75 min upcoming pass).
 */
function buildGroundTrack(sat: CompiledSatellite, now: Date): Feature<MultiLineString> | null {
  const startMin = -20;
  const endMin = 75;
  const stepMin = 1.5;
  const segments: [number, number][][] = [[]];
  let prevLon: number | null = null;
  let prevLat: number | null = null;

  for (let m = startMin; m <= endMin + 0.001; m += stepMin) {
    const t = new Date(now.getTime() + m * 60_000);
    const pos = propagateSingle(sat, t);
    if (!pos) continue;

    if (prevLon !== null && prevLat !== null && Math.abs(pos.lon - prevLon) > 180) {
      // Interpolate clean antimeridian seam at +/-180 deg
      const sign = prevLon > 0 ? 1 : -1;
      const edgeLon = sign * 180;
      const unwrappedNext = pos.lon + sign * 360;
      const frac = (edgeLon - prevLon) / (unwrappedNext - prevLon);
      const crossLat = prevLat + frac * (pos.lat - prevLat);
      segments[segments.length - 1].push([edgeLon, Math.round(crossLat * 1000) / 1000]);
      segments.push([[-edgeLon, Math.round(crossLat * 1000) / 1000]]);
    }

    segments[segments.length - 1].push([
      Math.round(pos.lon * 1000) / 1000,
      Math.round(pos.lat * 1000) / 1000,
    ]);
    prevLon = pos.lon;
    prevLat = pos.lat;
  }

  const valid = segments.filter((seg) => seg.length >= 2);
  if (valid.length === 0) return null;

  return {
    type: 'Feature',
    geometry: {
      type: 'MultiLineString',
      coordinates: valid,
    },
    properties: {
      name: sat.name,
      noradId: sat.noradId,
      group: sat.group,
      color: sat.color,
    },
  };
}

function buildTracksGeoJSON(
  sats: CompiledSatellite[],
  now: Date,
  activeConstellation: string,
  selectedNoradId: string | null
): FeatureCollection<MultiLineString> {
  const targets: CompiledSatellite[] = [];
  const added = new Set<string>();

  const pushUnique = (sat: CompiledSatellite) => {
    if (!added.has(sat.noradId)) {
      added.add(sat.noradId);
      targets.push(sat);
    }
  };

  if (selectedNoradId) {
    const selected = sats.find((s) => s.noradId === selectedNoradId);
    if (selected) pushUnique(selected);
  }

  if (activeConstellation === 'all') {
    for (const sat of sats) {
      if (sat.group === 'stations') pushUnique(sat);
    }
    // Add a few iconic EO & science tracks for rich orbital context
    const showcase = sats.filter(
      (s) =>
        s.name.includes('HST') ||
        s.name.includes('LANDSAT 9') ||
        s.name.includes('SENTINEL-2A') ||
        s.name.includes('AQUA')
    );
    for (const sat of showcase.slice(0, 4)) pushUnique(sat);
  } else {
    const matching = sats.filter((s) => s.group === activeConstellation);
    const maxTracks = activeConstellation === 'stations' ? 16 : 10;
    const step = Math.max(1, Math.floor(matching.length / maxTracks));
    for (let i = 0; i < matching.length && targets.length < maxTracks + 1; i += step) {
      pushUnique(matching[i]);
    }
  }

  const features: Feature<MultiLineString>[] = [];
  for (const sat of targets) {
    const track = buildGroundTrack(sat, now);
    if (track) features.push(track);
  }
  return { type: 'FeatureCollection', features };
}

function constellationFilter(constellation: string): FilterSpecification | undefined {
  if (constellation === 'all') return undefined;
  return ['==', ['get', 'group'], constellation];
}

export default defineView({
  id: 'live-satellites',
  category: 'space',
  order: 17,
  title: 'Live Orbiting Satellites (SGP4)',
  shortTitle: 'Live Satellites',
  badge: 'Live SGP4',
  subtitle:
    'Real-time SGP4 orbital propagation of the ISS, Tiangong, GPS/Galileo navigation shells, Earth observation, science, and Starlink spacecraft.',
  tags: ['space', 'satellites', 'iss', 'sgp4', 'live', 'orbits'],
  source: {
    label: 'CelesTrak NORAD GP Elements + satellite.js SGP4',
    url: 'https://celestrak.org/',
  },
  stage: {
    basemap: 'dark-nolabels',
    projection: 'globe',
    terrain: false,
    camera: { center: [-15, 24], zoom: 1.9, pitch: 18 },
  },
  controls: [
    {
      id: 'constellation',
      type: 'select',
      label: 'Constellation',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Constellations' },
        { value: 'stations', label: 'Space Stations' },
        { value: 'gnss', label: 'GPS & GNSS' },
        { value: 'earth-observation', label: 'Earth Observation' },
        { value: 'starlink', label: 'Starlink' },
        { value: 'science', label: 'Science' },
      ],
    },
    {
      id: 'showTracks',
      type: 'toggle',
      label: 'Orbital Ground Tracks',
      defaultValue: true,
    },
    {
      id: 'showLabels',
      type: 'toggle',
      label: 'Satellite Labels',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Orbital Constellations',
    stops: [
      { color: '#facc15', label: 'Space Stations (ISS, CSS)' },
      { color: '#38bdf8', label: 'GPS / Galileo (MEO)' },
      { color: '#34d399', label: 'Earth Observation (SSO)' },
      { color: '#c084fc', label: 'Starlink (LEO Shell)' },
      { color: '#fb7185', label: 'Science & Space Telescopes' },
    ],
  },
  bookmarks: [
    {
      label: 'ISS Live Pass / Space Stations',
      description: 'Low-Earth orbit crewed stations (~420 km altitude, 7.66 km/s)',
      camera: { center: [-30, 28], zoom: 2.3, pitch: 22 },
    },
    {
      label: 'Polar Earth Observation Belt',
      description: 'Sun-synchronous Landsat, Sentinel, and NASA EOS polar orbiters',
      camera: { center: [15, 68], zoom: 2.4, pitch: 25 },
    },
    {
      label: 'GPS Medium-Earth Orbit Shell',
      description: 'Global navigation constellations orbiting at ~20,200–23,200 km',
      camera: { center: [-95, 22], zoom: 1.8, pitch: 15 },
    },
    {
      label: 'Starlink Orbital Shells',
      description: '53° inclination LEO broadband shell spanning mid-latitudes',
      camera: { center: [10, 42], zoom: 2.2, pitch: 20 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    let disposed = false;
    let timerId: number | null = null;
    let tickCount = 0;
    let activeConstellation = String(controls.constellation ?? 'all');
    let selectedNoradId: string | null = null;

    onStatus('Loading CelesTrak NORAD TLE catalog and initializing SGP4 propagator…');
    const catalog = await loadSatelliteCatalog();
    if (disposed) {
      return { cleanup() {} };
    }

    const compiled = compileSatellites(catalog.records);
    const now = new Date();
    const initialSats = buildSatellitesGeoJSON(compiled, now);
    const initialTracks = buildTracksGeoJSON(compiled, now, activeConstellation, selectedNoradId);

    map.addSource(TRACK_SRC_ID, { type: 'geojson', data: initialTracks });
    map.addSource(SAT_SRC_ID, { type: 'geojson', data: initialSats });

    const showTracks = Boolean(controls.showTracks ?? true);
    const showLabels = Boolean(controls.showLabels ?? true);
    const filter = constellationFilter(activeConstellation);

    map.addLayer({
      id: TRACK_GLOW_LAYER_ID,
      type: 'line',
      source: TRACK_SRC_ID,
      layout: {
        visibility: showTracks ? 'visible' : 'none',
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 3.5, 5, 5.5],
        'line-opacity': 0.22,
        'line-blur': 2.5,
      },
    });

    map.addLayer({
      id: TRACK_LINE_LAYER_ID,
      type: 'line',
      source: TRACK_SRC_ID,
      layout: {
        visibility: showTracks ? 'visible' : 'none',
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.15, 5, 2.1],
        'line-opacity': 0.78,
        'line-dasharray': [4, 2],
      },
    });

    map.addLayer({
      id: SAT_GLOW_LAYER_ID,
      type: 'circle',
      source: SAT_SRC_ID,
      ...(filter ? { filter } : {}),
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1,
          ['case', ['==', ['get', 'isStation'], 1], 15, 7.5],
          5,
          ['case', ['==', ['get', 'isStation'], 1], 15, 11],
        ],
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.28,
        'circle-blur': 0.8,
      },
    });

    map.addLayer({
      id: SAT_DOT_LAYER_ID,
      type: 'circle',
      source: SAT_SRC_ID,
      ...(filter ? { filter } : {}),
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1,
          ['case', ['==', ['get', 'isStation'], 1], 6.2, 3.2],
          5,
          ['case', ['==', ['get', 'isStation'], 1], 6.2, 5.2],
        ],
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.96,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': ['case', ['==', ['get', 'isStation'], 1], 1.5, 0.75],
      },
    });

    map.addLayer({
      id: SAT_LABEL_LAYER_ID,
      type: 'symbol',
      source: SAT_SRC_ID,
      ...(filter ? { filter } : {}),
      layout: {
        visibility: showLabels ? 'visible' : 'none',
        'text-field': ['get', 'name'],
        'text-font': ['Open Sans Regular', 'Noto Sans Regular'],
        'text-size': ['case', ['==', ['get', 'isStation'], 1], 11.5, 9.5],
        'text-offset': [0, 1.25],
        'text-anchor': 'top',
        'text-optional': true,
        'symbol-sort-key': ['case', ['==', ['get', 'isStation'], 1], 0, 10],
      },
      paint: {
        'text-color': ['case', ['==', ['get', 'isStation'], 1], '#fef08a', '#e2e8f0'],
        'text-halo-color': 'rgba(2, 6, 23, 0.9)',
        'text-halo-width': 1.4,
      },
    });

    const updateStatus = (ts: Date) => {
      const mode = catalog.isLive ? 'Live CelesTrak TLE' : 'Snapshot TLE Catalog';
      const utc = ts.toISOString().slice(11, 19) + ' UTC';
      onStatus(`Propagating ${compiled.length} satellites via SGP4 (${mode}) • ${utc}`);
    };
    updateStatus(now);

    const refreshPositions = (forceTracks = false) => {
      if (disposed) return;
      const t = new Date();
      tickCount += 1;
      const satSrc = map.getSource(SAT_SRC_ID) as GeoJSONSource | undefined;
      if (satSrc) {
        satSrc.setData(buildSatellitesGeoJSON(compiled, t));
      }
      if (forceTracks || tickCount % 10 === 0) {
        const trackSrc = map.getSource(TRACK_SRC_ID) as GeoJSONSource | undefined;
        if (trackSrc) {
          trackSrc.setData(buildTracksGeoJSON(compiled, t, activeConstellation, selectedNoradId));
        }
      }
      updateStatus(t);
    };

    timerId = window.setInterval(() => refreshPositions(false), 2000);

    const handleClick = (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      const p = f.properties;
      const nid = String(p.noradId ?? '');
      selectedNoradId = nid || null;

      // Immediately draw the clicked satellite's 95-minute orbital ground track
      const trackSrc = map.getSource(TRACK_SRC_ID) as GeoJSONSource | undefined;
      if (trackSrc) {
        trackSrc.setData(
          buildTracksGeoJSON(compiled, new Date(), activeConstellation, selectedNoradId)
        );
      }

      const latNum = Number(p.lat ?? 0);
      const lonNum = Number(p.lon ?? 0);
      const latStr = `${Math.abs(latNum).toFixed(3)}° ${latNum >= 0 ? 'N' : 'S'}`;
      const lonStr = `${Math.abs(lonNum).toFixed(3)}° ${lonNum >= 0 ? 'E' : 'W'}`;

      onSelect({
        title: String(p.name ?? 'Satellite'),
        subtitle: `${String(p.groupLabel ?? 'Orbital')} • NORAD #${nid}`,
        properties: {
          'NORAD ID': nid,
          Constellation: String(p.groupLabel ?? 'Unknown'),
          Altitude: `${Number(p.altKm ?? 0).toFixed(1)} km`,
          Speed: `${Number(p.speedKmS ?? 0).toFixed(2)} km/s`,
          Position: `${latStr}, ${lonStr}`,
          'Live UTC': String(p.utc ?? new Date().toISOString()),
        },
        citation: catalog.isLive
          ? 'Source: Live CelesTrak GP TLE + SGP4'
          : 'Source: CelesTrak GP TLE Snapshot + SGP4',
        url: nid ? `https://celestrak.org/NORAD/elements/gp.php?CATNR=${nid}&FORMAT=tle` : undefined,
      });
    };

    const handleEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', SAT_DOT_LAYER_ID, handleClick);
    map.on('mouseenter', SAT_DOT_LAYER_ID, handleEnter);
    map.on('mouseleave', SAT_DOT_LAYER_ID, handleLeave);

    return {
      update(next) {
        const nextConstellation = String(next.constellation ?? 'all');
        const nextShowTracks = Boolean(next.showTracks ?? true);
        const nextShowLabels = Boolean(next.showLabels ?? true);

        const nextFilter = constellationFilter(nextConstellation);
        for (const id of [SAT_GLOW_LAYER_ID, SAT_DOT_LAYER_ID, SAT_LABEL_LAYER_ID]) {
          if (map.getLayer(id)) map.setFilter(id, nextFilter ?? null);
        }

        const trackVis = nextShowTracks ? 'visible' : 'none';
        if (map.getLayer(TRACK_GLOW_LAYER_ID)) {
          map.setLayoutProperty(TRACK_GLOW_LAYER_ID, 'visibility', trackVis);
        }
        if (map.getLayer(TRACK_LINE_LAYER_ID)) {
          map.setLayoutProperty(TRACK_LINE_LAYER_ID, 'visibility', trackVis);
        }
        if (map.getLayer(SAT_LABEL_LAYER_ID)) {
          map.setLayoutProperty(
            SAT_LABEL_LAYER_ID,
            'visibility',
            nextShowLabels ? 'visible' : 'none'
          );
        }

        if (nextConstellation !== activeConstellation) {
          activeConstellation = nextConstellation;
          refreshPositions(true);
        }
      },
      cleanup() {
        disposed = true;
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
        map.off('click', SAT_DOT_LAYER_ID, handleClick);
        map.off('mouseenter', SAT_DOT_LAYER_ID, handleEnter);
        map.off('mouseleave', SAT_DOT_LAYER_ID, handleLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [
          SAT_LABEL_LAYER_ID,
          SAT_DOT_LAYER_ID,
          SAT_GLOW_LAYER_ID,
          TRACK_LINE_LAYER_ID,
          TRACK_GLOW_LAYER_ID,
        ]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SAT_SRC_ID)) map.removeSource(SAT_SRC_ID);
        if (map.getSource(TRACK_SRC_ID)) map.removeSource(TRACK_SRC_ID);
      },
    };
  },
});
