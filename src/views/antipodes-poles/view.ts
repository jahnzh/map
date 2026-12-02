import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import type { GeoJSONSource, MapLayerMouseEvent, MapMouseEvent } from 'maplibre-gl';
import {
  defineView,
  greatCircleArcSegments,
  type SelectedFeature,
} from '../../lib/view-types';

const ANTIPODE_PTS_SRC = 'antipode-pts-src';
const ANTIPODE_ARC_SRC = 'antipode-arc-src';
const POLES_SRC = 'poles-inaccessibility-src';
const EXTREMES_SRC = 'extreme-geodesics-src';

const ANTIPODE_ARC_GLOW = 'antipode-arc-glow';
const ANTIPODE_ARC_LINE = 'antipode-arc-line';
const ANTIPODE_PTS_GLOW = 'antipode-pts-glow';
const ANTIPODE_PTS_DOT = 'antipode-pts-dot';
const POLES_RING = 'poles-inaccessibility-ring';
const POLES_DOT = 'poles-inaccessibility-dot';
const EXTREMES_GLOW = 'extreme-geodesics-glow';
const EXTREMES_LINE = 'extreme-geodesics-line';

interface PresetPair {
  id: string;
  label: string;
  nameA: string;
  nameB: string;
  coordsA: [number, number];
  note: string;
}

const PRESET_PAIRS: PresetPair[] = [
  {
    id: 'madrid',
    label: 'Madrid, Spain ↔ Weber, New Zealand',
    nameA: 'Madrid, Spain',
    nameB: 'Weber, North Island, New Zealand',
    coordsA: [-3.7038, 40.4168],
    note: 'One of the rare major capital-to-land antipodes on Earth—only ~4.4% of Earth’s surface has land opposite land.',
  },
  {
    id: 'buenos-aires',
    label: 'Buenos Aires ↔ Shanghai (near)',
    nameA: 'Buenos Aires, Argentina',
    nameB: 'Near Shanghai / Jiangsu Coast, China',
    coordsA: [-58.3816, -34.6037],
    note: 'The Río de la Plata basin sits almost directly opposite China’s Yangtze Delta, forming one of the largest populated antipode regions.',
  },
  {
    id: 'christchurch',
    label: 'Christchurch ↔ A Coruña, Spain',
    nameA: 'Christchurch, New Zealand',
    nameB: 'A Coruña, Galicia, Spain',
    coordsA: [172.6362, -43.5321],
    note: 'New Zealand’s South Island mirrors the Iberian Peninsula across the planet’s core.',
  },
  {
    id: 'taipei',
    label: 'Taipei ↔ Asunción (near), Paraguay',
    nameA: 'Taipei, Taiwan',
    nameB: 'Near Asunción / Formosa, Paraguay–Argentina',
    coordsA: [121.5654, 25.033],
    note: 'Nearly the entire island of Taiwan is directly antipodal to Paraguay and northern Argentina.',
  },
  {
    id: 'oslo',
    label: 'Oslo, Norway ↔ Southern Ocean',
    nameA: 'Oslo, Norway',
    nameB: 'Remote Southern Ocean (North of Antarctica)',
    coordsA: [10.7522, 59.9139],
    note: 'Like most of Northern Europe and North America, digging straight through Earth from Oslo exits into the vast Southern Ocean.',
  },
];

interface PoleOfInaccessibility {
  id: string;
  name: string;
  kind: 'Oceanic' | 'Continental' | 'Polar';
  coords: [number, number];
  distanceKm: string;
  location: string;
  story: string;
}

const POLES_OF_INACCESSIBILITY: PoleOfInaccessibility[] = [
  {
    id: 'point-nemo',
    name: 'Point Nemo (Oceanic Pole of Inaccessibility)',
    kind: 'Oceanic',
    coords: [-123.3933, -48.8767],
    distanceKm: '2,688 km from nearest land',
    location: 'South Pacific Ocean',
    story:
      'Equidistant from Ducie Island (Pitcairn), Motu Nui (Easter Island), and Maher Island (Antarctica). Often closer to astronauts on the International Space Station (400 km up) than to any human on land; used as the spacecraft cemetery.',
  },
  {
    id: 'eurasian-pole',
    name: 'Eurasian Pole of Inaccessibility',
    kind: 'Continental',
    coords: [86.6667, 46.2833],
    distanceKm: '2,645 km from nearest ocean',
    location: 'Gurbantünggüt Desert, Xinjiang, China',
    story:
      'The farthest point on Earth’s landmass from any open ocean, sitting deep in northern Xinjiang near Ürümqi and the Kazakhstan border.',
  },
  {
    id: 'north-america-pole',
    name: 'North American Pole of Inaccessibility',
    kind: 'Continental',
    coords: [-101.97, 43.36],
    distanceKm: '1,650 km from nearest ocean',
    location: 'Near Kyle, South Dakota, USA',
    story:
      'Located on the Pine Ridge Reservation in southwestern South Dakota, roughly equidistant from the Gulf of Mexico, Hudson Bay, and the Pacific.',
  },
  {
    id: 'south-america-pole',
    name: 'South American Pole of Inaccessibility',
    kind: 'Continental',
    coords: [-56.1, -14.05],
    distanceKm: '1,517 km from nearest ocean',
    location: 'Near Arenápolis, Mato Grosso, Brazil',
    story:
      'Deep in central Brazil near the Pantanal and Amazon watershed divide, equidistant from the Atlantic and Pacific coastlines.',
  },
  {
    id: 'africa-pole',
    name: 'African Pole of Inaccessibility',
    kind: 'Continental',
    coords: [26.17, 5.65],
    distanceKm: '1,814 km from nearest ocean',
    location: 'Near Obo, Central African Republic',
    story:
      'Situated close to the tripoint of the Central African Republic, South Sudan, and the Democratic Republic of the Congo.',
  },
  {
    id: 'australia-pole',
    name: 'Australian Pole of Inaccessibility',
    kind: 'Continental',
    coords: [132.2667, -23.17],
    distanceKm: '928 km from nearest ocean',
    location: 'Near Papunya, Northern Territory, Australia',
    story:
      'Roughly 210 km west-northwest of Alice Springs in the Red Centre, marking the deepest interior point of the Australian continent.',
  },
  {
    id: 'antarctic-pole',
    name: 'Southern (Antarctic) Pole of Inaccessibility',
    kind: 'Polar',
    coords: [54.97, -82.1],
    distanceKm: '~1,300 km from Southern Ocean',
    location: 'East Antarctic Ice Sheet (3,718 m)',
    story:
      'First reached by the 3rd Soviet Antarctic Expedition in December 1958, which left a small station topped by a bust of Lenin now buried up to its shoulders in snow.',
  },
  {
    id: 'arctic-pole',
    name: 'Northern (Arctic) Pole of Inaccessibility',
    kind: 'Polar',
    coords: [-174.98, 84.05],
    distanceKm: '1,008 km from nearest land',
    location: 'Arctic Ocean Pack Ice',
    story:
      'Located 661 km from the Geographic North Pole over shifting sea ice, equidistant from Ellesmere Island, Franz Josef Land, and the New Siberian Islands.',
  },
];

function normalizeLng(lng: number): number {
  let x = ((lng + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}

function computeAntipode([lng, lat]: [number, number]): [number, number] {
  const normLng = normalizeLng(lng);
  const antiLng = normLng > 0 ? normLng - 180 : normLng + 180;
  return [Number(antiLng.toFixed(4)), Number((-lat).toFixed(4))];
}

function formatCoord([lng, lat]: [number, number]): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(3)}° ${latDir}, ${Math.abs(lng).toFixed(3)}° ${lngDir}`;
}

function hemisphereLabel([lng, lat]: [number, number]): string {
  const ns = lat >= 0 ? 'Northern' : 'Southern';
  const ew = lng >= 0 ? 'Eastern' : 'Western';
  return `${ns} / ${ew}`;
}

/**
 * Exact antipodes have dot = -1 (sin(omega) = 0), so calling greatCircleArcSegments(A, B)
 * directly would be degenerate. Routing through a canonical orthogonal midpoint M (90° away
 * on the equator) produces a clean, antimeridian-safe 180° geodesic connecting A and B.
 */
function antipodalGreatCircleSegments(
  pointA: [number, number],
  pointB: [number, number]
): [number, number][][] {
  const midLng = normalizeLng(pointA[0] + 90);
  const midpoint: [number, number] = [midLng, 0];
  return [
    ...greatCircleArcSegments(pointA, midpoint, 48),
    ...greatCircleArcSegments(midpoint, pointB, 48),
  ];
}

/**
 * Computes the MAJOR (long-way-around) great-circle arc between two points by
 * rotating around the great-circle plane normal into 3 clean minor-arc legs.
 */
function majorGreatCircleSegments(
  from: [number, number],
  to: [number, number]
): [number, number][][] {
  const DEG = Math.PI / 180;
  const toVec = ([lon, lat]: [number, number]): [number, number, number] => [
    Math.cos(lat * DEG) * Math.cos(lon * DEG),
    Math.cos(lat * DEG) * Math.sin(lon * DEG),
    Math.sin(lat * DEG),
  ];
  const fromVec = ([x, y, z]: [number, number, number]): [number, number] => [
    Math.atan2(y, x) / DEG,
    Math.asin(Math.max(-1, Math.min(1, z))) / DEG,
  ];
  const cross = (
    a: [number, number, number],
    b: [number, number, number]
  ): [number, number, number] => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const vA = toVec(from);
  const vB = toVec(to);
  const dot = Math.max(-1, Math.min(1, vA[0] * vB[0] + vA[1] * vB[1] + vA[2] * vB[2]));
  const omega = Math.acos(dot);
  const majorSpan = 2 * Math.PI - omega;
  const rawAxis = cross(vA, vB);
  const len = Math.hypot(rawAxis[0], rawAxis[1], rawAxis[2]) || 1;
  const k: [number, number, number] = [rawAxis[0] / len, rawAxis[1] / len, rawAxis[2] / len];

  const rotate = (theta: number): [number, number] => {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const kv = cross(k, vA);
    const kd = k[0] * vA[0] + k[1] * vA[1] + k[2] * vA[2];
    return fromVec([
      vA[0] * c + kv[0] * s + k[0] * kd * (1 - c),
      vA[1] * c + kv[1] * s + k[1] * kd * (1 - c),
      vA[2] * c + kv[2] * s + k[2] * kd * (1 - c),
    ]);
  };

  const w1 = rotate(-majorSpan / 3);
  const w2 = rotate((-2 * majorSpan) / 3);
  return [
    ...greatCircleArcSegments(from, w1, 56),
    ...greatCircleArcSegments(w1, w2, 56),
    ...greatCircleArcSegments(w2, to, 56),
  ];
}

function buildExtremeGeodesicsFC(): FeatureCollection<LineString> {
  const oceanSegs = majorGreatCircleSegments([66.6, 25.2], [162.2, 58.6]);
  const landSegs = greatCircleArcSegments([118.6, 24.8], [-8.9, 37.0], 72);

  const features: Feature<LineString>[] = [];
  for (const seg of oceanSegs) {
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: seg },
      properties: {
        id: 'longest-ocean',
        kind: 'ocean',
        name: 'Longest Straight-Line Ocean Sail (32,090 km)',
        endpoints: 'Sonmiani, Pakistan (66.6°E, 25.2°N) → Karaginsky, Kamchatka (162.2°E, 58.6°N)',
        distance: '32,090 km (19,940 mi)',
        story:
          'Verified computationally by Rohan Chabukswar & Kushal Mukherjee (2018). Sailing southwest from Pakistan, threading between Madagascar and Africa, rounding Cape Horn, and crossing the entire Pacific to Russia’s Kamchatka Peninsula without ever touching land.',
      },
    });
  }
  for (const seg of landSegs) {
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: seg },
      properties: {
        id: 'longest-land',
        kind: 'land',
        name: 'Longest Straight-Line Land Path (11,241 km)',
        endpoints: 'Jinjiang, China (118.6°E, 24.8°N) → Sagres, Portugal (8.9°W, 37.0°N)',
        distance: '11,241 km (6,985 mi)',
        story:
          'Crosses 15 countries across Eurasia—from Fujian in southeastern China through Mongolia, Kazakhstan, Russia, Belarus, Poland, Germany, France, and Spain to the Atlantic cliffs of Sagres, Portugal—without crossing any ocean or major sea.',
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function buildPolesFC(): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: POLES_OF_INACCESSIBILITY.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: p.coords },
      properties: {
        id: p.id,
        name: p.name,
        kind: p.kind,
        distanceKm: p.distanceKm,
        location: p.location,
        story: p.story,
      },
    })),
  };
}

export default defineView({
  id: 'antipodes-poles',
  category: 'society',
  order: 32,
  title: 'Antipodes, Poles of Inaccessibility & Extreme Geodesics',
  shortTitle: 'Antipodes & Poles',
  badge: 'Interactive',
  subtitle:
    'Click anywhere on the 3D globe to drop an exact antipode pair 20,004 km apart, alongside Earth’s 8 Poles of Inaccessibility and longest straight-line ocean & land paths.',
  tags: ['antipodes', 'geodesics', 'point-nemo', 'interactive', 'extremes', 'geography'],
  source: {
    label: 'WGS84 Geodesics & Chabukswar–Mukherjee (2018)',
    url: 'https://arxiv.org/abs/1804.07389',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [-10.0, 22.0], zoom: 1.85, pitch: 8 },
  },
  controls: [
    {
      id: 'presetPair',
      type: 'select',
      label: 'Famous Land Antipodes',
      defaultValue: 'madrid',
      options: [
        { value: 'madrid', label: 'Madrid ↔ Weber NZ' },
        { value: 'buenos-aires', label: 'Buenos Aires ↔ Shanghai' },
        { value: 'christchurch', label: 'Christchurch ↔ A Coruña' },
        { value: 'taipei', label: 'Taipei ↔ Asunción' },
        { value: 'oslo', label: 'Oslo ↔ Southern Ocean' },
        { value: 'custom', label: 'Click Anywhere' },
      ],
    },
    {
      id: 'showPoles',
      type: 'toggle',
      label: 'Poles of Inaccessibility',
      defaultValue: true,
    },
    {
      id: 'showExtremes',
      type: 'toggle',
      label: 'Longest Ocean & Land Straight Paths',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Antipodes & Earth Extremes',
    stops: [
      { color: '#38bdf8', label: 'Point A (Selected / Clicked)' },
      { color: '#f43f5e', label: 'Point B (Exact Antipode · 20,004 km)' },
      { color: '#f59e0b', label: 'Poles of Inaccessibility (8)' },
      { color: '#2dd4bf', label: 'Longest Straight Ocean Sail (32,090 km)' },
      { color: '#a855f7', label: 'Longest Straight Land Path (11,241 km)' },
    ],
  },
  bookmarks: [
    {
      label: 'Point Nemo (Oceanic Pole)',
      description: '2,688 km from the nearest land in the South Pacific spacecraft cemetery',
      camera: { center: [-123.3933, -48.8767], zoom: 3.2, pitch: 12 },
    },
    {
      label: 'Eurasian Pole (Xinjiang)',
      description: '2,645 km from any ocean—deepest continental point on Earth',
      camera: { center: [86.6667, 46.2833], zoom: 4.0, pitch: 14 },
    },
    {
      label: 'Madrid ↔ New Zealand Antipode',
      description: 'Rare land-to-land antipode pairing Iberia with New Zealand',
      camera: { center: [-3.7038, 40.4168], zoom: 2.3, pitch: 10 },
    },
    {
      label: 'Longest Straight-Line Sail',
      description: '32,090 km non-stop great circle from Pakistan around Cape Horn to Kamchatka',
      camera: { center: [-78.0, -36.0], zoom: 1.75, pitch: 8 },
    },
  ],
  mount(map, controls, onSelect, onStatus) {
    const polesFC = buildPolesFC();
    const extremesFC = buildExtremeGeodesicsFC();

    const makeAntipodeData = (pointA: [number, number], labelA: string, labelB: string) => {
      const pointB = computeAntipode(pointA);
      const ptsFC: FeatureCollection<Point> = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: pointA },
            properties: { role: 'A', label: labelA },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: pointB },
            properties: { role: 'B', label: labelB },
          },
        ],
      };
      const segs = antipodalGreatCircleSegments(pointA, pointB);
      const arcFC: FeatureCollection<LineString> = {
        type: 'FeatureCollection',
        features: segs.map((coords) => ({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: coords },
          properties: { kind: 'antipode' },
        })),
      };
      return { pointB, ptsFC, arcFC };
    };

    const initialPreset =
      PRESET_PAIRS.find((p) => p.id === String(controls.presetPair ?? 'madrid')) ?? PRESET_PAIRS[0];
    const initPair = makeAntipodeData(
      initialPreset.coordsA,
      initialPreset.nameA,
      initialPreset.nameB
    );

    map.addSource(EXTREMES_SRC, { type: 'geojson', data: extremesFC });
    map.addSource(POLES_SRC, { type: 'geojson', data: polesFC });
    map.addSource(ANTIPODE_ARC_SRC, { type: 'geojson', data: initPair.arcFC });
    map.addSource(ANTIPODE_PTS_SRC, { type: 'geojson', data: initPair.ptsFC });

    const showExtremes = Boolean(controls.showExtremes ?? true);
    const showPoles = Boolean(controls.showPoles ?? true);

    // Extreme straight-line ocean & land geodesics
    map.addLayer({
      id: EXTREMES_GLOW,
      type: 'line',
      source: EXTREMES_SRC,
      layout: { visibility: showExtremes ? 'visible' : 'none', 'line-cap': 'round' },
      paint: {
        'line-color': ['match', ['get', 'kind'], 'ocean', '#2dd4bf', '#a855f7'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 5.5, 6, 9],
        'line-opacity': 0.22,
        'line-blur': 3,
      },
    });

    map.addLayer({
      id: EXTREMES_LINE,
      type: 'line',
      source: EXTREMES_SRC,
      layout: { visibility: showExtremes ? 'visible' : 'none', 'line-cap': 'round' },
      paint: {
        'line-color': ['match', ['get', 'kind'], 'ocean', '#2dd4bf', '#a855f7'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 2.2, 6, 3.6],
        'line-opacity': 0.9,
      },
    });

    // Active Antipode connecting great-circle arc
    map.addLayer({
      id: ANTIPODE_ARC_GLOW,
      type: 'line',
      source: ANTIPODE_ARC_SRC,
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': '#f43f5e',
        'line-width': 7,
        'line-opacity': 0.25,
        'line-blur': 3,
      },
    });

    map.addLayer({
      id: ANTIPODE_ARC_LINE,
      type: 'line',
      source: ANTIPODE_ARC_SRC,
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': '#fb7185',
        'line-width': 2.5,
        'line-dasharray': [3, 2],
        'line-opacity': 0.95,
      },
    });

    // Poles of Inaccessibility
    map.addLayer({
      id: POLES_RING,
      type: 'circle',
      source: POLES_SRC,
      layout: { visibility: showPoles ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 8, 6, 13],
        'circle-color': 'rgba(245, 158, 11, 0.14)',
        'circle-stroke-color': '#f59e0b',
        'circle-stroke-width': 1.6,
      },
    });

    map.addLayer({
      id: POLES_DOT,
      type: 'circle',
      source: POLES_SRC,
      layout: { visibility: showPoles ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 4.5, 6, 7],
        'circle-color': '#f59e0b',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.5,
      },
    });

    // Active Point A (#38bdf8) & Antipode Point B (#f43f5e)
    map.addLayer({
      id: ANTIPODE_PTS_GLOW,
      type: 'circle',
      source: ANTIPODE_PTS_SRC,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 13, 6, 18],
        'circle-color': ['match', ['get', 'role'], 'A', '#38bdf8', '#f43f5e'],
        'circle-opacity': 0.3,
        'circle-blur': 0.7,
      },
    });

    map.addLayer({
      id: ANTIPODE_PTS_DOT,
      type: 'circle',
      source: ANTIPODE_PTS_SRC,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 6.5, 6, 9.5],
        'circle-color': ['match', ['get', 'role'], 'A', '#38bdf8', '#f43f5e'],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2.2,
      },
    });

    const emitAntipodeSelection = (
      pointA: [number, number],
      pointB: [number, number],
      title: string,
      note: string
    ) => {
      const sel: SelectedFeature = {
        title,
        subtitle: 'Exact Earth Antipodes · Half-Circumference Geodesic',
        properties: {
          'Point A (Blue)': formatCoord(pointA),
          'Antipode B (Rose)': formatCoord(pointB),
          'Hemisphere Pair': `${hemisphereLabel(pointA)} ↔ ${hemisphereLabel(pointB)}`,
          'Surface Distance': '20,004 km (12,430 mi · 180°)',
          'Straight-Through Tunnel': '12,742 km (Earth diameter)',
          Context: note,
        },
        citation: 'Click anywhere on the globe to place a new antipode pair',
      };
      onSelect(sel);
      onStatus(
        `Antipode pinned: ${formatCoord(pointA)} ↔ ${formatCoord(pointB)} · click anywhere on the globe to move`
      );
    };

    const setAntipodePair = (
      pointA: [number, number],
      labelA: string,
      labelB: string,
      note: string
    ) => {
      const nextData = makeAntipodeData(pointA, labelA, labelB);
      const ptsSrc = map.getSource(ANTIPODE_PTS_SRC) as GeoJSONSource | undefined;
      const arcSrc = map.getSource(ANTIPODE_ARC_SRC) as GeoJSONSource | undefined;
      ptsSrc?.setData(nextData.ptsFC);
      arcSrc?.setData(nextData.arcFC);
      emitAntipodeSelection(pointA, nextData.pointB, `${labelA} ↔ ${labelB}`, note);
    };

    // Show the default famous pair right on mount
    emitAntipodeSelection(
      initialPreset.coordsA,
      initPair.pointB,
      `${initialPreset.nameA} ↔ ${initialPreset.nameB}`,
      initialPreset.note
    );

    let lastPresetId = String(controls.presetPair ?? 'madrid');

    // Click handler: inspect Pole or Extreme Geodesic if hit, otherwise place Point A & Antipode B!
    const onMapClick = (e: MapMouseEvent) => {
      const activeLayers = [POLES_DOT, EXTREMES_LINE].filter((id) => {
        if (!map.getLayer(id)) return false;
        return map.getLayoutProperty(id, 'visibility') !== 'none';
      });

      if (activeLayers.length > 0) {
        const hits = map.queryRenderedFeatures(e.point, { layers: activeLayers });
        if (hits.length > 0) {
          const hit = hits[0];
          const p = hit.properties ?? {};
          if (hit.layer.id === POLES_DOT) {
            const pole = POLES_OF_INACCESSIBILITY.find((item) => item.id === p.id);
            if (pole) {
              onSelect({
                title: pole.name,
                subtitle: `${pole.kind} Pole of Inaccessibility · ${pole.location}`,
                properties: {
                  Classification: `${pole.kind} Pole of Inaccessibility`,
                  'Farthest Distance': pole.distanceKm,
                  Location: pole.location,
                  Coordinates: formatCoord(pole.coords),
                  'Exact Antipode': formatCoord(computeAntipode(pole.coords)),
                  Story: pole.story,
                },
                citation: 'Global Poles of Inaccessibility Atlas',
              });
              return;
            }
          } else if (hit.layer.id === EXTREMES_LINE) {
            onSelect({
              title: String(p.name ?? 'Extreme Geodesic'),
              subtitle: String(p.distance ?? ''),
              properties: {
                Endpoints: String(p.endpoints ?? ''),
                'Great-Circle Length': String(p.distance ?? ''),
                Significance: String(p.story ?? ''),
              },
              citation: 'Source: Chabukswar & Mukherjee (2018), arXiv:1804.07389',
              url: 'https://arxiv.org/abs/1804.07389',
            });
            return;
          }
        }
      }

      const clicked: [number, number] = [
        Number(normalizeLng(e.lngLat.lng).toFixed(4)),
        Number(Math.max(-89.9, Math.min(89.9, e.lngLat.lat)).toFixed(4)),
      ];
      setAntipodePair(
        clicked,
        'Point A',
        'Antipode B',
        'Direct opposite point through Earth’s center. Rotate the globe 180° along the dashed geodesic to see where you emerge!'
      );
    };

    const onEnterInteractive = (_e: MapLayerMouseEvent) => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeaveInteractive = () => {
      map.getCanvas().style.cursor = 'crosshair';
    };

    map.getCanvas().style.cursor = 'crosshair';
    map.on('click', onMapClick);
    map.on('mouseenter', POLES_DOT, onEnterInteractive);
    map.on('mouseleave', POLES_DOT, onLeaveInteractive);
    map.on('mouseenter', EXTREMES_LINE, onEnterInteractive);
    map.on('mouseleave', EXTREMES_LINE, onLeaveInteractive);

    return {
      update(next) {
        const nextPoles = Boolean(next.showPoles ?? true);
        const nextExtremes = Boolean(next.showExtremes ?? true);
        const nextPresetId = String(next.presetPair ?? 'madrid');

        for (const id of [POLES_RING, POLES_DOT]) {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', nextPoles ? 'visible' : 'none');
          }
        }
        for (const id of [EXTREMES_GLOW, EXTREMES_LINE]) {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', nextExtremes ? 'visible' : 'none');
          }
        }

        if (nextPresetId !== lastPresetId) {
          lastPresetId = nextPresetId;
          const preset = PRESET_PAIRS.find((p) => p.id === nextPresetId);
          if (preset) {
            setAntipodePair(preset.coordsA, preset.nameA, preset.nameB, preset.note);
            map.flyTo({
              center: preset.coordsA,
              zoom: 2.2,
              pitch: 8,
              duration: 1200,
              essential: true,
            });
          } else {
            onStatus('Click anywhere on the globe to drop a custom antipode pair');
          }
        }
      },
      cleanup() {
        map.off('click', onMapClick);
        map.off('mouseenter', POLES_DOT, onEnterInteractive);
        map.off('mouseleave', POLES_DOT, onLeaveInteractive);
        map.off('mouseenter', EXTREMES_LINE, onEnterInteractive);
        map.off('mouseleave', EXTREMES_LINE, onLeaveInteractive);
        map.getCanvas().style.cursor = '';
        for (const id of [
          ANTIPODE_PTS_DOT,
          ANTIPODE_PTS_GLOW,
          POLES_DOT,
          POLES_RING,
          ANTIPODE_ARC_LINE,
          ANTIPODE_ARC_GLOW,
          EXTREMES_LINE,
          EXTREMES_GLOW,
        ]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const src of [ANTIPODE_PTS_SRC, ANTIPODE_ARC_SRC, POLES_SRC, EXTREMES_SRC]) {
          if (map.getSource(src)) map.removeSource(src);
        }
      },
    };
  },
});
