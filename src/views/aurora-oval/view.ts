import type { Feature, FeatureCollection, Point } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

interface AuroraSnapshot {
  observationTime?: string;
  forecastTime?: string;
  kp?: number | null;
  kpTime?: string | null;
  coordinates: [number, number, number][];
}

interface RawOvationResponse {
  'Observation Time'?: string;
  'Forecast Time'?: string;
  coordinates?: [number, number, number][];
}

interface ViewingHotspot {
  name: string;
  country: string;
  hemisphere: 'Northern (Borealis)' | 'Southern (Australis)';
  lat: number;
  lon: number;
  magLat: string;
  season: string;
  note: string;
}

const OVATION_URL = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json';
const KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';

const AURORA_SRC_ID = 'noaa-aurora-src';
const SPOTS_SRC_ID = 'aurora-hotspots-src';
const AURORA_HEAT_LAYER_ID = 'noaa-aurora-heat';
const AURORA_GLOW_LAYER_ID = 'noaa-aurora-glow';
const SPOTS_HALO_LAYER_ID = 'aurora-spots-halo';
const SPOTS_PIN_LAYER_ID = 'aurora-spots-pin';
const SPOTS_LABEL_LAYER_ID = 'aurora-spots-label';

const VIEWING_HOTSPOTS: ViewingHotspot[] = [
  {
    name: 'Tromsø',
    country: 'Norway',
    hemisphere: 'Northern (Borealis)',
    lat: 69.649,
    lon: 18.955,
    magLat: '66.6° N',
    season: 'Sep – Apr',
    note: 'Directly beneath the auroral oval; coastal fjords & mild Gulf Stream climate.',
  },
  {
    name: 'Abisko',
    country: 'Sweden',
    hemisphere: 'Northern (Borealis)',
    lat: 68.35,
    lon: 18.831,
    magLat: '65.3° N',
    season: 'Sep – Apr',
    note: 'Famous "Blue Hole" rain-shadow microclimate delivers exceptional clear skies.',
  },
  {
    name: 'Reykjavik',
    country: 'Iceland',
    hemisphere: 'Northern (Borealis)',
    lat: 64.147,
    lon: -21.943,
    magLat: '64.9° N',
    season: 'Sep – Apr',
    note: 'High magnetic latitude despite sub-Arctic geographic latitude.',
  },
  {
    name: 'Fairbanks',
    country: 'United States (Alaska)',
    hemisphere: 'Northern (Borealis)',
    lat: 64.838,
    lon: -147.716,
    magLat: '65.4° N',
    season: 'Aug – Apr',
    note: 'Interior continental climate with clear winter nights under peak auroral belt.',
  },
  {
    name: 'Yellowknife',
    country: 'Canada (NWT)',
    hemisphere: 'Northern (Borealis)',
    lat: 62.454,
    lon: -114.372,
    magLat: '69.0° N',
    season: 'Nov – Apr',
    note: 'Flat horizon and crisp dry skies near the geomagnetic auroral crown.',
  },
  {
    name: 'Rovaniemi',
    country: 'Finland',
    hemisphere: 'Northern (Borealis)',
    lat: 66.503,
    lon: 25.729,
    magLat: '63.2° N',
    season: 'Sep – Mar',
    note: 'Arctic Circle capital of Finnish Lapland with 150+ aurora nights per year.',
  },
  {
    name: 'Longyearbyen (Svalbard)',
    country: 'Norway',
    hemisphere: 'Northern (Borealis)',
    lat: 78.223,
    lon: 15.627,
    magLat: '75.3° N',
    season: 'Nov – Feb',
    note: 'Polar night allows rare daytime red cusp aurora directly overhead.',
  },
  {
    name: 'Murmansk',
    country: 'Russia',
    hemisphere: 'Northern (Borealis)',
    lat: 68.959,
    lon: 33.083,
    magLat: '64.9° N',
    season: 'Sep – Apr',
    note: 'Largest city north of the Arctic Circle on the Kola Peninsula.',
  },
  {
    name: 'Ushuaia',
    country: 'Argentina',
    hemisphere: 'Southern (Australis)',
    lat: -54.802,
    lon: -68.303,
    magLat: '45.6° S',
    season: 'May – Sep',
    note: 'Southernmost city on Earth; catches Aurora Australis during G2+ geomagnetic storms.',
  },
  {
    name: 'Queenstown',
    country: 'New Zealand',
    hemisphere: 'Southern (Australis)',
    lat: -45.031,
    lon: 168.663,
    magLat: '51.8° S',
    season: 'Mar – Sep',
    note: 'Dark Southern Alps skies facing unobstructed southern magnetic horizons.',
  },
  {
    name: 'Hobart',
    country: 'Australia (Tasmania)',
    hemisphere: 'Southern (Australis)',
    lat: -42.882,
    lon: 147.327,
    magLat: '52.1° S',
    season: 'Mar – Sep',
    note: 'Closer to the South Magnetic Pole than Patagonia; prime Southern Lights coast.',
  },
];

interface LoadedAurora {
  observationTime: string;
  forecastTime: string;
  kp: number | null;
  isLive: boolean;
  points: [number, number, number][];
}

let cachedAurora: LoadedAurora | null = null;

function parseKp(raw: unknown): number | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const last = raw[raw.length - 1];
  if (last && typeof last === 'object' && !Array.isArray(last)) {
    const rec = last as Record<string, unknown>;
    const val = Number(rec.Kp ?? rec.kp);
    return Number.isFinite(val) ? val : null;
  }
  if (Array.isArray(last) && last.length >= 2) {
    const val = Number(last[1]);
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

function kpConditionLabel(kp: number | null): string {
  if (kp === null) return 'Unknown';
  if (kp >= 8) return 'G4–G5 Severe/Extreme Storm';
  if (kp >= 7) return 'G3 Strong Storm';
  if (kp >= 6) return 'G2 Moderate Storm';
  if (kp >= 5) return 'G1 Minor Storm';
  if (kp >= 4) return 'Active Magnetosphere';
  if (kp >= 3) return 'Unsettled';
  return 'Quiet';
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5500): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

async function loadAuroraData(): Promise<LoadedAurora> {
  if (cachedAurora) return cachedAurora;

  try {
    const [ovation, kpRaw] = await Promise.all([
      fetchJsonWithTimeout<RawOvationResponse>(OVATION_URL, 6000),
      fetchJsonWithTimeout<unknown>(KP_URL, 4500).catch(() => null),
    ]);

    const coords = ovation.coordinates ?? [];
    const points: [number, number, number][] = [];
    for (const pt of coords) {
      if (pt.length < 3) continue;
      const prob = Number(pt[2]);
      if (prob < 5) continue;
      const rawLon = Number(pt[0]);
      const lat = Number(pt[1]);
      const lon = rawLon > 180 ? rawLon - 360 : rawLon;
      points.push([lon, lat, prob]);
    }

    if (points.length > 0) {
      cachedAurora = {
        observationTime: ovation['Observation Time'] ?? new Date().toISOString(),
        forecastTime: ovation['Forecast Time'] ?? '',
        kp: parseKp(kpRaw),
        isLive: true,
        points,
      };
      return cachedAurora;
    }
  } catch {
    // Fall back to bundled NOAA OVATION snapshot
  }

  const snap = await fetchCachedJson<AuroraSnapshot>(dataUrl('aurora-snapshot.json')).catch(
    (): AuroraSnapshot => ({ coordinates: [] })
  );

  cachedAurora = {
    observationTime: snap.observationTime ?? 'Snapshot',
    forecastTime: snap.forecastTime ?? '',
    kp: typeof snap.kp === 'number' ? snap.kp : null,
    isLive: false,
    points: snap.coordinates ?? [],
  };
  return cachedAurora;
}

function buildAuroraGeoJSON(points: [number, number, number][]): FeatureCollection<Point> {
  const features: Feature<Point>[] = points.map(([lon, lat, prob]) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: { prob },
  }));
  return { type: 'FeatureCollection', features };
}

function nearestAuroraProb(lat: number, lon: number, points: [number, number, number][]): number {
  let bestDist = Infinity;
  let bestProb = 0;
  for (const [pLon, pLat, prob] of points) {
    const dLat = pLat - lat;
    let dLon = Math.abs(pLon - lon);
    if (dLon > 180) dLon = 360 - dLon;
    const d2 = dLat * dLat + dLon * dLon;
    if (d2 < bestDist) {
      bestDist = d2;
      bestProb = prob;
    }
  }
  return bestDist <= 16 ? bestProb : 0;
}

function buildHotspotsGeoJSON(points: [number, number, number][]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: VIEWING_HOTSPOTS.map((spot) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [spot.lon, spot.lat] },
      properties: {
        name: spot.name,
        country: spot.country,
        hemisphere: spot.hemisphere,
        magLat: spot.magLat,
        season: spot.season,
        note: spot.note,
        localProb: nearestAuroraProb(spot.lat, spot.lon, points),
      },
    })),
  };
}

export default defineView({
  id: 'aurora-oval',
  category: 'space',
  order: 18,
  title: 'Live Aurora Oval (NOAA OVATION)',
  shortTitle: 'Aurora Oval',
  badge: 'Live NOAA',
  subtitle:
    'Real-time polar auroral probability oval from NOAA Space Weather Prediction Center OVATION Prime model and live planetary Kp geomagnetic index.',
  tags: ['space', 'aurora', 'noaa', 'live', 'polar', 'geomagnetic'],
  source: {
    label: 'NOAA SWPC OVATION Prime & Planetary K-Index',
    url: 'https://www.swpc.noaa.gov/products/aurora-30-minute-forecast',
  },
  stage: {
    basemap: 'dark-nolabels',
    projection: 'globe',
    terrain: false,
    camera: { center: [10, 68], zoom: 2.35, pitch: 18 },
  },
  controls: [
    {
      id: 'minProb',
      type: 'range',
      label: 'Min Aurora Probability',
      min: 5,
      max: 60,
      step: 5,
      defaultValue: 10,
      format: (v) => `${Math.round(v)}%+`,
    },
    {
      id: 'intensity',
      type: 'range',
      label: 'Aurora Glow Intensity',
      min: 0.3,
      max: 1.0,
      step: 0.05,
      defaultValue: 0.85,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      id: 'showSpots',
      type: 'toggle',
      label: 'Prime Viewing Hotspots',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Aurora Viewing Probability',
    gradient: 'linear-gradient(90deg, rgba(34,197,94,0.2), #22c55e, #14b8a6, #c084fc)',
    stops: [
      { color: '#22c55e', label: 'Low–Moderate (10–30%)' },
      { color: '#14b8a6', label: 'High (30–60%)' },
      { color: '#c084fc', label: 'Intense Substorm (60%+)' },
      { color: '#fef08a', label: 'Viewing Hotspot' },
    ],
  },
  bookmarks: [
    {
      label: 'North Polar Oval (Tromsø & Iceland)',
      description: 'Nordic & North Atlantic auroral belt across Norway, Sweden, Finland & Iceland',
      camera: { center: [5, 68.5], zoom: 3.1, pitch: 22 },
    },
    {
      label: 'Alaska & Yukon Belt',
      description: 'Fairbanks and Yellowknife beneath the North American auroral zone',
      camera: { center: [-132, 64.5], zoom: 3.1, pitch: 20 },
    },
    {
      label: 'Southern Aurora Australis',
      description: 'Antarctic auroral ring sweeping toward Tasmania, New Zealand & Patagonia',
      camera: { center: [135, -66], zoom: 2.3, pitch: 18 },
    },
    {
      label: 'Arctic Full-Oval Overview',
      description: 'Complete circumpolar geomagnetic ring centered over the Arctic Ocean',
      camera: { center: [0, 84], zoom: 1.95, pitch: 8 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    let disposed = false;
    onStatus('Fetching live NOAA SWPC OVATION aurora oval & planetary Kp index…');

    const aurora = await loadAuroraData();
    if (disposed) {
      return { cleanup() {} };
    }

    const auroraFC = buildAuroraGeoJSON(aurora.points);
    const spotsFC = buildHotspotsGeoJSON(aurora.points);

    map.addSource(AURORA_SRC_ID, { type: 'geojson', data: auroraFC });
    map.addSource(SPOTS_SRC_ID, { type: 'geojson', data: spotsFC });

    const minProb = Number(controls.minProb ?? 10);
    const intensity = Number(controls.intensity ?? 0.85);
    const showSpots = Boolean(controls.showSpots ?? true);
    const probFilter: FilterSpecification = ['>=', ['get', 'prob'], minProb];

    map.addLayer({
      id: AURORA_HEAT_LAYER_ID,
      type: 'heatmap',
      source: AURORA_SRC_ID,
      filter: probFilter,
      paint: {
        'heatmap-weight': ['interpolate', ['linear'], ['get', 'prob'], 5, 0.12, 35, 0.65, 80, 1.0],
        'heatmap-intensity': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1,
          intensity * 1.15,
          5,
          intensity * 2.1,
        ],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 1, 14, 4, 24, 7, 38],
        'heatmap-opacity': Math.min(0.95, intensity * 0.9),
        'heatmap-color': [
          'interpolate',
          ['linear'],
          ['heatmap-density'],
          0,
          'rgba(0, 0, 0, 0)',
          0.18,
          'rgba(34, 197, 94, 0.45)',
          0.42,
          '#22c55e',
          0.68,
          '#14b8a6',
          0.86,
          '#a855f7',
          1.0,
          '#e879f9',
        ],
      },
    });

    map.addLayer({
      id: AURORA_GLOW_LAYER_ID,
      type: 'circle',
      source: AURORA_SRC_ID,
      filter: probFilter,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 5, 4, 11, 7, 20],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['get', 'prob'],
          5,
          '#22c55e',
          35,
          '#14b8a6',
          70,
          '#c084fc',
        ],
        'circle-opacity': ['interpolate', ['linear'], ['get', 'prob'], 5, 0.08 * intensity, 60, 0.34 * intensity],
        'circle-blur': 1.0,
      },
    });

    const spotVis = showSpots ? 'visible' : 'none';

    map.addLayer({
      id: SPOTS_HALO_LAYER_ID,
      type: 'circle',
      source: SPOTS_SRC_ID,
      layout: { visibility: spotVis },
      paint: {
        'circle-radius': 11,
        'circle-color': '#fef08a',
        'circle-opacity': 0.22,
        'circle-blur': 0.7,
      },
    });

    map.addLayer({
      id: SPOTS_PIN_LAYER_ID,
      type: 'circle',
      source: SPOTS_SRC_ID,
      layout: { visibility: spotVis },
      paint: {
        'circle-radius': 5,
        'circle-color': '#fef08a',
        'circle-stroke-color': '#0f172a',
        'circle-stroke-width': 1.5,
      },
    });

    map.addLayer({
      id: SPOTS_LABEL_LAYER_ID,
      type: 'symbol',
      source: SPOTS_SRC_ID,
      layout: {
        visibility: spotVis,
        'text-field': ['get', 'name'],
        'text-font': ['Open Sans Regular', 'Noto Sans Regular'],
        'text-size': 11,
        'text-offset': [0, 1.2],
        'text-anchor': 'top',
      },
      paint: {
        'text-color': '#fef9c3',
        'text-halo-color': 'rgba(2, 6, 23, 0.92)',
        'text-halo-width': 1.5,
      },
    });

    const kpText = aurora.kp !== null ? `Kp ${aurora.kp.toFixed(1)} (${kpConditionLabel(aurora.kp)})` : 'Kp N/A';
    const obsClean = aurora.observationTime.replace('T', ' ').replace(':00Z', ' UTC');
    const sourceTag = aurora.isLive ? 'Live NOAA SWPC' : 'Snapshot fallback';
    onStatus(`${sourceTag} • Obs ${obsClean} • ${kpText}`);

    const handleClick = (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      const p = f.properties;
      onSelect({
        title: `${String(p.name)} — Aurora Hotspot`,
        subtitle: `${String(p.country)} • ${String(p.hemisphere)}`,
        properties: {
          'Overhead Probability': `${Number(p.localProb ?? 0)}%`,
          'Planetary Kp': aurora.kp !== null ? `${aurora.kp.toFixed(1)} (${kpConditionLabel(aurora.kp)})` : 'Unavailable',
          'Magnetic Latitude': String(p.magLat ?? ''),
          'Prime Season': String(p.season ?? ''),
          'Observation UTC': obsClean,
          Notes: String(p.note ?? ''),
        },
        citation: aurora.isLive
          ? 'Source: Live NOAA SWPC OVATION Prime & Planetary K-Index'
          : 'Source: NOAA SWPC OVATION Snapshot',
        url: 'https://www.swpc.noaa.gov/products/aurora-30-minute-forecast',
      });
    };

    const handleEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', SPOTS_PIN_LAYER_ID, handleClick);
    map.on('mouseenter', SPOTS_PIN_LAYER_ID, handleEnter);
    map.on('mouseleave', SPOTS_PIN_LAYER_ID, handleLeave);

    return {
      update(next) {
        const nextProb = Number(next.minProb ?? 10);
        const nextIntensity = Number(next.intensity ?? 0.85);
        const nextShowSpots = Boolean(next.showSpots ?? true);
        const nextFilter: FilterSpecification = ['>=', ['get', 'prob'], nextProb];

        if (map.getLayer(AURORA_HEAT_LAYER_ID)) {
          map.setFilter(AURORA_HEAT_LAYER_ID, nextFilter);
          map.setPaintProperty(AURORA_HEAT_LAYER_ID, 'heatmap-opacity', Math.min(0.95, nextIntensity * 0.9));
          map.setPaintProperty(AURORA_HEAT_LAYER_ID, 'heatmap-intensity', [
            'interpolate',
            ['linear'],
            ['zoom'],
            1,
            nextIntensity * 1.15,
            5,
            nextIntensity * 2.1,
          ]);
        }
        if (map.getLayer(AURORA_GLOW_LAYER_ID)) {
          map.setFilter(AURORA_GLOW_LAYER_ID, nextFilter);
          map.setPaintProperty(AURORA_GLOW_LAYER_ID, 'circle-opacity', [
            'interpolate',
            ['linear'],
            ['get', 'prob'],
            5,
            0.08 * nextIntensity,
            60,
            0.34 * nextIntensity,
          ]);
        }
        const vis = nextShowSpots ? 'visible' : 'none';
        for (const id of [SPOTS_HALO_LAYER_ID, SPOTS_PIN_LAYER_ID, SPOTS_LABEL_LAYER_ID]) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
        }
      },
      cleanup() {
        disposed = true;
        map.off('click', SPOTS_PIN_LAYER_ID, handleClick);
        map.off('mouseenter', SPOTS_PIN_LAYER_ID, handleEnter);
        map.off('mouseleave', SPOTS_PIN_LAYER_ID, handleLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [
          SPOTS_LABEL_LAYER_ID,
          SPOTS_PIN_LAYER_ID,
          SPOTS_HALO_LAYER_ID,
          AURORA_GLOW_LAYER_ID,
          AURORA_HEAT_LAYER_ID,
        ]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SPOTS_SRC_ID)) map.removeSource(SPOTS_SRC_ID);
        if (map.getSource(AURORA_SRC_ID)) map.removeSource(AURORA_SRC_ID);
      },
    };
  },
});
