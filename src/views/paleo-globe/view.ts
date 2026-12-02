import type { Feature, FeatureCollection, MultiLineString, Point, Polygon, Position } from 'geojson';
import type { GeoJSONSource, Map as MapLibreMap, MapLayerMouseEvent } from 'maplibre-gl';
import {
  dataUrl,
  defineView,
  fetchCachedJson,
  greatCircleArcSegments,
  type ControlValues,
} from '../../lib/view-types';

// Every step the slider offers is a bundled file: public/data/paleo/coast-<Ma>.json.
const STEP_MA = 20;
const MAX_MA = 540;
const DEFAULT_MA = 200;
const PLAY_INTERVAL_MS = 1100;

const MODEL = 'MULLER2022';
const POINTS_ENDPOINT = 'https://gws.gplates.org/reconstruct/reconstruct_points/';
const CITATION =
  'Reconstructed by the GPlates Web Service (EarthByte) with plate model MULLER2022: ' +
  'Müller et al. 2022, Solid Earth 13, 1127–1159, doi:10.5194/se-13-1127-2022. ' +
  'Model files CC BY 4.0, doi:10.5281/zenodo.10910449. ' +
  'Present-day city coordinates: Natural Earth 1:50m populated places (public domain).';

const COLOR_OCEAN = '#0b1c30';
const COLOR_LAND = '#b9a67a';
const COLOR_COAST = '#efe6c8';
const COLOR_GHOST = '#7dd3fc';
const COLOR_CITY = '#f97316';

const OCEAN_SRC = 'paleo-globe-ocean-src';
const LAND_SRC = 'paleo-globe-land-src';
const COAST_SRC = 'paleo-globe-coast-src';
const GHOST_SRC = 'paleo-globe-ghost-src';
const TRACK_SRC = 'paleo-globe-track-src';
const NOW_SRC = 'paleo-globe-now-src';
const CITY_SRC = 'paleo-globe-city-src';

const OCEAN_LAYER = 'paleo-globe-ocean';
const LAND_LAYER = 'paleo-globe-land';
const COAST_LAYER = 'paleo-globe-coast';
const GHOST_LAYER = 'paleo-globe-ghost';
const TRACK_LAYER = 'paleo-globe-track';
const NOW_LAYER = 'paleo-globe-now';
const CITY_LAYER = 'paleo-globe-city';
const LABEL_LAYER = 'paleo-globe-label';
const LABEL_IMAGE_PREFIX = 'paleo-globe-label-';

const ALL_LAYERS = [
  LABEL_LAYER,
  CITY_LAYER,
  NOW_LAYER,
  TRACK_LAYER,
  GHOST_LAYER,
  LAND_LAYER,
  COAST_LAYER,
  OCEAN_LAYER,
];
const ALL_SOURCES = [CITY_SRC, NOW_SRC, TRACK_SRC, GHOST_SRC, COAST_SRC, LAND_SRC, OCEAN_SRC];
const CITY_LAYERS = [TRACK_LAYER, NOW_LAYER, CITY_LAYER, LABEL_LAYER];

interface CityRecord {
  name: string;
  country: string;
  neId: number;
  lon: number;
  lat: number;
  /** Position at each entry of `steps`; null where the crust did not exist yet. */
  path: ([number, number] | null)[];
}

interface CitiesFile {
  model: string;
  steps: number[];
  cities: CityRecord[];
}

interface PreparedStep {
  land: FeatureCollection<Polygon>;
  outline: Feature<MultiLineString>;
  /** The polygon rings as drawn (cut at the polar caps), for deriving other outlines. */
  rings: Position[][];
  polygons: number;
}

/*
 * The map draws from Web Mercator tiles, which end at 85.0511° of latitude. A vertex
 * beyond that is flattened onto the tile edge, and MapLibre fills from an edge lying
 * there to the pole. So inside that 5° cap land can only be drawn as wedges running
 * from the cap's rim to the pole; left alone, a polygon that crosses the cap near the
 * pole comes out as a full disc and one lying wholly inside it as nothing.
 *
 * Instead every polygon is cut flat at CAP_SAFE, and the cap is drawn as 1° sectors:
 * a sector is land when the polygons cover more than half of its area, averaged with
 * its neighbours.
 */
const RAD = Math.PI / 180;
const CAP_LAT = 85.0511;
const CAP_SAFE = 85.0;
const CAP_STRIP_LAT = 84.9;
const CAP_SECTORS = 360;
const CAP_AREA = 1 - Math.sin(CAP_LAT * RAD);
// Meridians sampled per sector, off the 0.1° grid the vertices sit on.
const CAP_SAMPLE_OFFSETS = [0.13, 0.38, 0.63, 0.88];
const CAP_SMOOTH = 4;

/**
 * Adds to `coverage`, per sector, the share of the sector's area inside the cap that
 * the ring covers. The ring is read as a flat longitude/latitude polygon, which is how
 * the service delivers it: cut at the antimeridian and, where it contains a pole, closed
 * along the pole itself.
 */
function addCapCoverage(ring: Position[], sign: 1 | -1, coverage: Float32Array) {
  let lonMin = Infinity;
  let lonMax = -Infinity;
  for (const p of ring) {
    if (p[0] < lonMin) lonMin = p[0];
    if (p[0] > lonMax) lonMax = p[0];
  }
  const first = Math.max(0, Math.floor(lonMin + 180) - 1);
  const last = Math.min(CAP_SECTORS - 1, Math.ceil(lonMax + 180));
  for (let k = first; k <= last; k++) {
    for (const offset of CAP_SAMPLE_OFFSETS) {
      const lon = -180 + k + offset;
      const crossings: number[] = [];
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1];
        const b = ring[i];
        if ((a[0] <= lon) === (b[0] <= lon)) continue;
        crossings.push(sign * (a[1] + ((lon - a[0]) / (b[0] - a[0])) * (b[1] - a[1])));
      }
      crossings.sort((x, y) => x - y);
      for (let j = 1; j < crossings.length; j += 2) {
        const lo = Math.max(crossings[j - 1], CAP_LAT);
        const hi = Math.min(crossings[j], 90);
        if (hi > lo) {
          coverage[k] += (Math.sin(hi * RAD) - Math.sin(lo * RAD)) / CAP_AREA / CAP_SAMPLE_OFFSETS.length;
        }
      }
    }
  }
}

/** The ring with everything inside a cap pulled back to the cap's rim; null if nothing is left. */
function cutAtCaps(ring: Position[], north: Float32Array, south: Float32Array): Position[] | null {
  let inNorth = false;
  let inSouth = false;
  for (const p of ring) {
    if (p[1] > CAP_LAT) inNorth = true;
    else if (p[1] < -CAP_LAT) inSouth = true;
  }
  if (!inNorth && !inSouth) return ring;
  if (inNorth) addCapCoverage(ring, 1, north);
  if (inSouth) addCapCoverage(ring, -1, south);

  const cut: Position[] = [];
  for (const p of ring.slice(0, -1)) {
    const lat = Math.max(-CAP_SAFE, Math.min(CAP_SAFE, p[1]));
    const prev = cut[cut.length - 1];
    if (!prev || prev[0] !== p[0] || prev[1] !== lat) cut.push([p[0], lat]);
  }
  // Along a rim only the points where the ring arrives and leaves matter. Whatever it did
  // in between (wander inside the cap, run along the antimeridian to the pole and back)
  // now lies on that one line and would be drawn as a zero-width spike.
  const onRim = (p: Position) => Math.abs(p[1]) === CAP_SAFE;
  const n = cut.length;
  const out = cut.filter((p, i) => {
    const prev = cut[(i + n - 1) % n];
    const next = cut[(i + 1) % n];
    return !(onRim(p) && prev[1] === p[1] && next[1] === p[1]);
  });
  if (out.length < 3) return null;
  out.push([out[0][0], out[0][1]]);
  return out;
}

function capWedges(coverage: Float32Array, sign: 1 | -1): Feature<Polygon>[] {
  // A sector narrows to nothing at the pole, so a lone one reads as a needle. Averaging
  // over neighbours drops slivers of land or sea narrower than about CAP_SMOOTH sectors.
  const land = new Array<boolean>(CAP_SECTORS);
  for (let k = 0; k < CAP_SECTORS; k++) {
    let sum = 0;
    for (let d = -CAP_SMOOTH; d <= CAP_SMOOTH; d++) {
      sum += coverage[(k + d + CAP_SECTORS) % CAP_SECTORS];
    }
    land[k] = sum / (2 * CAP_SMOOTH + 1) > 0.5;
  }
  const wedges: Feature<Polygon>[] = [];
  let k = 0;
  while (k < CAP_SECTORS) {
    if (!land[k]) {
      k++;
      continue;
    }
    const from = k;
    while (k < CAP_SECTORS && land[k]) k++;
    const a = -180 + from;
    const b = -180 + k;
    wedges.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [a, sign * CAP_STRIP_LAT],
          [b, sign * CAP_STRIP_LAT],
          [b, sign * 90],
          [a, sign * 90],
          [a, sign * CAP_STRIP_LAT],
        ]],
      },
    });
  }
  return wedges;
}

function pointInRing(x: number, y: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1];
    const b = ring[i];
    if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) {
      inside = !inside;
    }
  }
  return inside;
}

// How far outside an edge to look for a neighbouring polygon: more than the 0.1° the
// coordinates are rounded to, less than any strait worth an outline.
const SEAM_PROBE_DEG = 0.15;

/**
 * Coast lines of a set of polygons without the lines that are not coast: an edge two
 * polygons share (the model cuts continents into blocks), an edge along the antimeridian
 * (where the service cut a polygon in two), and an edge along a polar cap's rim.
 *
 * With `probeSeams`, an edge is also dropped when another polygon lies just outside it.
 * That catches block boundaries whose two sides do not share vertices. It costs a
 * point-in-polygon test per edge, so it is used for the ghost outline, which is drawn
 * over the land, and not for each step's coast line, which the land covers anyway.
 */
function coastOutline(rings: Position[][], probeSeams = false): Position[][] {
  const key = (a: Position, b: Position) => {
    const ka = `${a[0]},${a[1]}`;
    const kb = `${b[0]},${b[1]}`;
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };
  const uses = new Map<string, number>();
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const k = key(ring[i - 1], ring[i]);
      uses.set(k, (uses.get(k) ?? 0) + 1);
    }
  }

  // Bounding box and winding of every ring, for the seam probe.
  const boxes: [number, number, number, number][] = [];
  const outward: number[] = [];
  if (probeSeams) {
    for (const ring of rings) {
      const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
      let area = 0;
      for (let i = 0; i < ring.length; i++) {
        const [x, y] = ring[i];
        if (x < box[0]) box[0] = x;
        if (y < box[1]) box[1] = y;
        if (x > box[2]) box[2] = x;
        if (y > box[3]) box[3] = y;
        if (i > 0) area += ring[i - 1][0] * y - x * ring[i - 1][1];
      }
      boxes.push(box);
      outward.push(area > 0 ? 1 : -1); // counter-clockwise: the outside is to the right
    }
  }
  const neighbourOutside = (r: number, a: Position, b: Position) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const reach = (outward[r] * SEAM_PROBE_DEG) / (Math.hypot(dx, dy) || 1);
    const x = (a[0] + b[0]) / 2 + dy * reach;
    const y = (a[1] + b[1]) / 2 - dx * reach;
    for (let o = 0; o < rings.length; o++) {
      const box = boxes[o];
      if (o === r || x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
      if (pointInRing(x, y, rings[o])) return true;
    }
    return false;
  };

  const lines: Position[][] = [];
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    let current: Position[] | null = null;
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1];
      const b = ring[i];
      const onAntimeridian = Math.abs(a[0]) >= 179.95 && Math.abs(b[0]) >= 179.95;
      const onCapRim = Math.abs(a[1]) >= CAP_SAFE && Math.abs(b[1]) >= CAP_SAFE;
      if (
        onAntimeridian ||
        onCapRim ||
        (uses.get(key(a, b)) ?? 0) > 1 ||
        (probeSeams && neighbourOutside(r, a, b))
      ) {
        current = null;
        continue;
      }
      if (!current) {
        current = [a];
        lines.push(current);
      }
      current.push(b);
    }
  }
  return lines;
}

function prepareStep(raw: FeatureCollection<Polygon>): PreparedStep {
  const north = new Float32Array(CAP_SECTORS);
  const south = new Float32Array(CAP_SECTORS);
  const features: Feature<Polygon>[] = [];
  const drawnRings: Position[][] = [];
  for (const feature of raw.features) {
    const rings: Position[][] = [];
    for (const ring of feature.geometry.coordinates) {
      const treated = cutAtCaps(ring, north, south);
      if (!treated) {
        if (rings.length === 0) break; // the outer ring is gone, so are its holes
        continue;
      }
      rings.push(treated);
    }
    if (rings.length === 0) continue;
    drawnRings.push(...rings);
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: rings } });
  }
  features.push(...capWedges(north, 1), ...capWedges(south, -1));
  return {
    land: { type: 'FeatureCollection', features },
    outline: {
      type: 'Feature',
      properties: {},
      geometry: { type: 'MultiLineString', coordinates: coastOutline(drawnRings) },
    },
    rings: drawnRings,
    // A patch over a gap in the source is land to draw, not one of the source's polygons.
    polygons: raw.features.filter((feature) => !feature.properties?.patch).length,
  };
}

const preparedSteps = new Map<number, Promise<PreparedStep>>();

function loadStep(ma: number): Promise<PreparedStep> {
  const existing = preparedSteps.get(ma);
  if (existing) return existing;
  const job = fetchCachedJson<FeatureCollection<Polygon>>(dataUrl(`paleo/coast-${ma}.json`)).then(prepareStep);
  preparedSteps.set(ma, job);
  job.catch(() => preparedSteps.delete(ma));
  return job;
}

// The present-day outline never changes, so it is derived once per page load.
let ghostLines: Position[][] | null = null;

function ghostOutline(present: PreparedStep): Feature<MultiLineString> {
  ghostLines ??= coastOutline(present.rings, true);
  return { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: ghostLines } };
}

function snapTime(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_MA;
  return Math.min(MAX_MA, Math.max(0, Math.round(n / STEP_MA) * STEP_MA));
}

function timeLabel(ma: number): string {
  return ma === 0 ? 'Present day' : `${ma} Ma`;
}

function formatPosition(lon: number, lat: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(1)}°${ns}, ${Math.abs(lon).toFixed(1)}°${ew}`;
}

function cityFeatures(file: CitiesFile, ma: number): {
  then: FeatureCollection<Point>;
  tracks: FeatureCollection<MultiLineString>;
  placed: number;
} {
  const idx = file.steps.indexOf(ma);
  const then: Feature<Point>[] = [];
  const tracks: Feature<MultiLineString>[] = [];
  for (const city of file.cities) {
    const pos = idx >= 0 ? city.path[idx] : null;
    if (!pos) continue; // no crust under the city at this time: no marker
    then.push({
      type: 'Feature',
      properties: {
        neId: city.neId,
        icon: `${LABEL_IMAGE_PREFIX}${city.neId}`,
      },
      geometry: { type: 'Point', coordinates: pos },
    });
    // The city's path from today back to the selected time, one leg per step.
    const lines: Position[][] = [];
    for (let i = 1; i <= idx; i++) {
      const from = city.path[i - 1];
      const to = city.path[i];
      if (!from || !to) break;
      for (const segment of greatCircleArcSegments(from, to, 6)) {
        const last = lines[lines.length - 1];
        const tail = last?.[last.length - 1];
        if (last && tail && tail[0] === segment[0][0] && tail[1] === segment[0][1]) {
          last.push(...segment.slice(1));
        } else {
          lines.push([...segment]);
        }
      }
    }
    if (lines.length > 0) {
      tracks.push({
        type: 'Feature',
        properties: { neId: city.neId },
        geometry: { type: 'MultiLineString', coordinates: lines },
      });
    }
  }
  return {
    then: { type: 'FeatureCollection', features: then },
    tracks: { type: 'FeatureCollection', features: tracks },
    placed: then.length,
  };
}

/** A city name drawn to an image, so labels need no font from the basemap's glyph server. */
function labelImage(text: string): ImageData | null {
  const ratio = 2;
  const font = `600 ${12 * ratio}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.font = font;
  const pad = 4 * ratio;
  canvas.width = Math.ceil(ctx.measureText(text).width) + pad * 2;
  canvas.height = 18 * ratio;
  ctx.font = font; // resizing the canvas resets its state
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3 * ratio;
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
  ctx.strokeText(text, pad, canvas.height / 2);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(text, pad, canvas.height / 2);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function setVisible(map: MapLibreMap, layerId: string, visible: boolean) {
  if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
}

/** Every control a bookmark's fact depends on, so a bookmark always lands the same way. */
function at(ma: number): ControlValues {
  return { time: ma, play: false, ghost: true, cities: true };
}

export default defineView({
  id: 'paleo-globe',
  category: 'earth',
  order: 37,
  title: 'Continents Through Deep Time',
  shortTitle: 'Paleo Globe',
  badge: '540 Myr',
  subtitle:
    'Drag one slider and the continents move: today’s coastlines rotated back through 540 million years by the Müller et al. 2022 plate model, with 22 cities riding their plates.',
  tags: ['plate tectonics', 'paleogeography', 'pangaea', 'deep time', 'time-series'],
  source: {
    label: 'GPlates Web Service · Müller et al. 2022 plate model (CC BY 4.0)',
    url: 'https://zenodo.org/records/10910449',
  },
  stage: {
    basemap: 'dark-nolabels',
    projection: 'globe',
    terrain: false,
    camera: { center: [5, 0], zoom: 1.7, pitch: 0 },
  },
  controls: [
    {
      id: 'time',
      type: 'range',
      label: 'Million years ago',
      min: 0,
      max: MAX_MA,
      step: STEP_MA,
      defaultValue: DEFAULT_MA,
      format: timeLabel,
    },
    {
      id: 'play',
      type: 'toggle',
      label: 'Auto-play backwards from the slider’s time',
      defaultValue: false,
    },
    {
      id: 'ghost',
      type: 'toggle',
      label: 'Present-day coastline (ghost outline)',
      defaultValue: true,
    },
    {
      id: 'cities',
      type: 'toggle',
      label: 'City markers & drift tracks',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Plate Reconstruction (MULLER2022)',
    stops: [
      { color: COLOR_LAND, label: 'Today’s coastlines, moved to where the model puts them' },
      { color: COLOR_GHOST, label: 'Present day: coastline outline and city positions (rings)' },
      { color: COLOR_CITY, label: 'City at the selected time, with its track back from today' },
      {
        color: '#64748b',
        label:
          'Shapes are today’s shorelines moved rigidly, 20 Myr per step: past sea levels and coasts differed. A city’s marker is dropped while the crust under it did not exist yet.',
      },
      {
        color: '#64748b',
        label:
          'Positions before about 200 Ma depend on the model’s reference frame: this mantle frame and the paleomagnetic frame of Merdith et al. 2021 diverge further back. Within 5° of a pole, shapes are approximate.',
      },
      {
        color: '#64748b',
        label:
          'Müller et al. 2022, Solid Earth 13, 1127–1159. Model files CC BY 4.0, doi:10.5281/zenodo.10910449, reconstructed by the GPlates Web Service.',
      },
    ],
  },
  bookmarks: [
    {
      label: 'Central Atlantic, 200 Ma',
      description:
        'New York (13.5°N, 18.0°W) and Casablanca (14.3°N, 3.8°W) are neighbours inside Pangaea, about 1,500 km apart; today 5,800 km of ocean separate them',
      camera: { center: [-10, 14], zoom: 3.1 },
      controls: at(200),
    },
    {
      label: 'India’s run, 80 Ma',
      description:
        'Mumbai is at 28.6°S, mid-ocean. It sat at 41.4°S at 200 Ma and is at 19.1°N today: 48 degrees of latitude in 80 million years, traced by its track',
      camera: { center: [50, -25], zoom: 2.4 },
      controls: at(80),
    },
    {
      label: 'Oslo’s drift, 300 Ma',
      description:
        'Oslo is at 29.4°N. Its track runs north through 34.5°N at 200 Ma and 48.2°N at 100 Ma to 59.9°N today',
      camera: { center: [10, 40], zoom: 2.6 },
      controls: at(300),
    },
    {
      label: 'Polar Australia, 200 Ma',
      description: 'Sydney reconstructs to 74.6°S, 132.2°E, well inside the Antarctic Circle',
      camera: { center: [130, -70], zoom: 1.2 },
      controls: at(200),
    },
    {
      label: 'South Atlantic before it opened, 200 Ma',
      description:
        'Rio de Janeiro reconstructs to 32.1°S, 20.4°W, about 1,900 km from Douala with no ocean between them (6,500 km today)',
      camera: { center: [-20, -32], zoom: 3 },
      controls: at(200),
    },
  ],
  async mount(map, controls, onSelect, onStatus, setControls) {
    let sliderMa = snapTime(controls.time);
    let shownMa = sliderMa;
    let playing = Boolean(controls.play ?? false);
    let showGhost = Boolean(controls.ghost ?? true);
    let showCities = Boolean(controls.cities ?? true);
    let disposed = false;
    let requestId = 0;
    let playTimer: number | undefined;

    onStatus(`Loading ${timeLabel(sliderMa)}…`);
    const [citiesFile, present, first] = await Promise.all([
      fetchCachedJson<CitiesFile>(dataUrl('paleo/cities.json')),
      loadStep(0),
      loadStep(sliderMa),
    ]);
    const cityById = new Map(citiesFile.cities.map((c) => [c.neId, c]));
    const firstCities = cityFeatures(citiesFile, sliderMa);

    map.addSource(OCEAN_SRC, {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [[[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]],
        },
      },
    });
    map.addSource(LAND_SRC, { type: 'geojson', data: first.land });
    map.addSource(COAST_SRC, { type: 'geojson', data: first.outline });
    map.addSource(GHOST_SRC, { type: 'geojson', data: ghostOutline(present) });
    map.addSource(TRACK_SRC, { type: 'geojson', data: firstCities.tracks });
    map.addSource(NOW_SRC, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: citiesFile.cities.map((c) => ({
          type: 'Feature',
          properties: { neId: c.neId },
          geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
        })),
      },
    });
    map.addSource(CITY_SRC, { type: 'geojson', data: firstCities.then });

    const labelImages: string[] = [];
    for (const city of citiesFile.cities) {
      const id = `${LABEL_IMAGE_PREFIX}${city.neId}`;
      const image = labelImage(city.name);
      if (!image) continue;
      if (map.hasImage(id)) map.removeImage(id);
      map.addImage(id, image, { pixelRatio: 2 });
      labelImages.push(id);
    }

    // The ocean layer covers the present-day basemap, so only the reconstruction shows.
    map.addLayer({
      id: OCEAN_LAYER,
      type: 'fill',
      source: OCEAN_SRC,
      paint: { 'fill-color': COLOR_OCEAN, 'fill-antialias': false },
    });
    // The coast line sits under the land, so only its outer half shows: a rim along real
    // coasts, and nothing along the seams between the blocks a continent is cut into.
    map.addLayer({
      id: COAST_LAYER,
      type: 'line',
      source: COAST_SRC,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': COLOR_COAST,
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.6, 5, 3],
      },
    });
    map.addLayer({
      id: LAND_LAYER,
      type: 'fill',
      source: LAND_SRC,
      paint: { 'fill-color': COLOR_LAND },
    });
    map.addLayer({
      id: GHOST_LAYER,
      type: 'line',
      source: GHOST_SRC,
      layout: { visibility: showGhost ? 'visible' : 'none', 'line-join': 'round' },
      paint: {
        'line-color': COLOR_GHOST,
        'line-opacity': 0.55,
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 5, 1.3],
      },
    });
    const cityVisibility = showCities ? 'visible' : 'none';
    map.addLayer({
      id: TRACK_LAYER,
      type: 'line',
      source: TRACK_SRC,
      layout: { visibility: cityVisibility, 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': COLOR_CITY,
        'line-opacity': 0.8,
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1, 5, 2],
      },
    });
    map.addLayer({
      id: NOW_LAYER,
      type: 'circle',
      source: NOW_SRC,
      layout: { visibility: cityVisibility },
      paint: {
        'circle-radius': 4,
        'circle-color': 'rgba(0, 0, 0, 0)',
        'circle-stroke-color': COLOR_GHOST,
        'circle-stroke-width': 1.5,
      },
    });
    map.addLayer({
      id: CITY_LAYER,
      type: 'circle',
      source: CITY_SRC,
      layout: { visibility: cityVisibility },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 4, 5, 6.5],
        'circle-color': COLOR_CITY,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.2,
      },
    });
    map.addLayer({
      id: LABEL_LAYER,
      type: 'symbol',
      source: CITY_SRC,
      layout: {
        visibility: cityVisibility,
        'icon-image': ['get', 'icon'],
        'icon-anchor': 'left',
        'icon-offset': [10, 0],
        'icon-padding': 1,
      },
    });

    const report = (ma: number, step: PreparedStep, placed: number) => {
      const total = citiesFile.cities.length;
      const cityNote =
        placed === total ? `${total} cities` : `${placed} of ${total} cities (the others’ crust did not exist yet)`;
      const playNote = playing ? 'Playing · ' : '';
      onStatus(`${playNote}${timeLabel(ma)} · ${step.polygons} coastline polygons · ${cityNote}`);
    };
    report(sliderMa, first, firstCities.placed);

    const prefetchNeighbours = (ma: number) => {
      for (const near of [ma + STEP_MA, ma - STEP_MA]) {
        if (near >= 0 && near <= MAX_MA) void loadStep(near).catch(() => undefined);
      }
    };
    prefetchNeighbours(sliderMa);

    const show = async (ma: number) => {
      const id = ++requestId;
      let step: PreparedStep;
      try {
        step = await loadStep(ma);
      } catch (error) {
        if (!disposed && id === requestId) {
          onStatus(error instanceof Error ? error.message : `Unable to load ${timeLabel(ma)}`);
        }
        return;
      }
      if (disposed || id !== requestId) return;
      shownMa = ma;
      const cities = cityFeatures(citiesFile, ma);
      (map.getSource(LAND_SRC) as GeoJSONSource | undefined)?.setData(step.land);
      (map.getSource(COAST_SRC) as GeoJSONSource | undefined)?.setData(step.outline);
      (map.getSource(CITY_SRC) as GeoJSONSource | undefined)?.setData(cities.then);
      (map.getSource(TRACK_SRC) as GeoJSONSource | undefined)?.setData(cities.tracks);
      report(ma, step, cities.placed);
      prefetchNeighbours(ma);
    };

    const stopPlay = () => {
      if (playTimer !== undefined) window.clearTimeout(playTimer);
      playTimer = undefined;
    };
    const schedulePlay = () => {
      stopPlay();
      playTimer = window.setTimeout(async () => {
        playTimer = undefined;
        if (disposed || !playing) return;
        const target = shownMa >= MAX_MA ? 0 : shownMa + STEP_MA;
        await show(target);
        if (disposed || !playing) return;
        // The slider follows the step just drawn. `sliderMa` is set first, so the
        // `update` this causes sees no move and does not restart play. A slider moved
        // while the step loaded has replaced it: then `shownMa` is not the target.
        if (shownMa === target && sliderMa !== target) {
          sliderMa = target;
          setControls({ time: target });
        }
        schedulePlay();
      }, PLAY_INTERVAL_MS);
    };
    if (playing) schedulePlay();

    const onClick = (e: MapLayerMouseEvent) => {
      const city = cityById.get(Number(e.features?.[0]?.properties?.neId));
      if (!city) return;
      const ma = shownMa;
      const pos = city.path[citiesFile.steps.indexOf(ma)];
      if (!pos) return;
      const shift = city.lat - pos[1];
      const properties: Record<string, string | number> = {
        'Position today': formatPosition(city.lon, city.lat),
      };
      if (ma > 0) {
        properties[`Position at ${ma} Ma`] = formatPosition(pos[0], pos[1]);
        properties['Latitude change since'] =
          `${Math.abs(shift).toFixed(1)}° ${shift >= 0 ? 'northward' : 'southward'}`;
      }
      properties['Plate model'] = `${citiesFile.model} (mantle reference frame)`;
      onSelect({
        title: city.name,
        subtitle: `${city.country} · ${ma === 0 ? 'present day' : `${ma} million years ago`}`,
        properties,
        citation: CITATION,
        url: `${POINTS_ENDPOINT}?points=${city.lon},${city.lat}&time=${ma}&model=${MODEL}`,
      });
    };
    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };
    map.on('click', CITY_LAYER, onClick);
    map.on('mouseenter', CITY_LAYER, onEnter);
    map.on('mouseleave', CITY_LAYER, onLeave);

    return {
      update(next) {
        const nextMa = snapTime(next.time);
        const nextPlaying = Boolean(next.play ?? false);
        const timeMoved = nextMa !== sliderMa;
        const playChanged = nextPlaying !== playing;
        sliderMa = nextMa;
        playing = nextPlaying;

        if (timeMoved || (playChanged && !playing && shownMa !== sliderMa)) {
          // The slider leads: moving it restarts play from there. Stopping play shows the
          // slider's time, which during play is the step last drawn.
          void show(sliderMa);
        } else if (playChanged) {
          void show(shownMa); // refresh the status line
        }
        if (playing) {
          if (timeMoved || playChanged) schedulePlay();
        } else {
          stopPlay();
        }

        const nextGhost = Boolean(next.ghost ?? true);
        if (nextGhost !== showGhost) {
          showGhost = nextGhost;
          setVisible(map, GHOST_LAYER, showGhost);
        }
        const nextCities = Boolean(next.cities ?? true);
        if (nextCities !== showCities) {
          showCities = nextCities;
          for (const id of CITY_LAYERS) setVisible(map, id, showCities);
          if (!showCities) onSelect(null);
        }
      },
      cleanup() {
        disposed = true;
        stopPlay();
        map.off('click', CITY_LAYER, onClick);
        map.off('mouseenter', CITY_LAYER, onEnter);
        map.off('mouseleave', CITY_LAYER, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of ALL_LAYERS) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const id of ALL_SOURCES) {
          if (map.getSource(id)) map.removeSource(id);
        }
        for (const id of labelImages) {
          if (map.hasImage(id)) map.removeImage(id);
        }
      },
    };
  },
});
