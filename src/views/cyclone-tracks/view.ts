import type { Feature, FeatureCollection, LineString, MultiLineString } from 'geojson';
import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  MapGeoJSONFeature,
  MapMouseEvent,
} from 'maplibre-gl';
import {
  dataUrl,
  defineView,
  fetchCachedJson,
  type ControlValues,
  type SelectedFeature,
} from '../../lib/view-types';

const ALL_SRC = 'cyclone-tracks-all-src';
const SEASON_SRC = 'cyclone-tracks-season-src';
const PICK_SRC = 'cyclone-tracks-pick-src';

const ALL_LAYER = 'cyclone-tracks-all';
const SEASON_CASING = 'cyclone-tracks-season-casing';
const SEASON_LAYER = 'cyclone-tracks-season';
const PICK_HALO = 'cyclone-tracks-pick-halo';
const PICK_LAYER = 'cyclone-tracks-pick';

/** NCEI's IBTrACS product page: the dataset's home, with its data access and documentation. */
const IBTRACS_PAGE = 'https://www.ncei.noaa.gov/products/international-best-track-archive';

/** Top-most first, the order a click prefers them in. */
const HIT_LAYERS = [PICK_LAYER, SEASON_LAYER, ALL_LAYER];
const HIT_PX = 4;

/**
 * Saffir–Simpson Hurricane Wind Scale in knots, as the IBTrACS v04r01 column
 * documentation lists it for USA_SSHS and https://www.nhc.noaa.gov/aboutsshws.php
 * for the hurricane categories. The legend, the line colour and the inspector
 * all read this table.
 */
const SCALE = [
  { min: 34, name: 'Tropical storm', range: '34–63 kt', color: '#60a5fa' },
  { min: 64, name: 'Category 1', range: '64–82 kt', color: '#fef08a' },
  { min: 83, name: 'Category 2', range: '83–95 kt', color: '#fcd34d' },
  { min: 96, name: 'Category 3', range: '96–112 kt', color: '#fb923c' },
  { min: 113, name: 'Category 4', range: '113–136 kt', color: '#ef4444' },
  { min: 137, name: 'Category 5', range: '137 kt and over', color: '#e879f9' },
];

/** BASIN codes and names from the IBTrACS v04r01 column documentation. */
const BASINS: Record<string, string> = {
  NA: 'North Atlantic',
  EP: 'Eastern North Pacific',
  WP: 'Western North Pacific',
  NI: 'North Indian',
  SI: 'South Indian',
  SP: 'Southern Pacific',
  SA: 'South Atlantic',
};

/** Wind averaging period of each WMO agency, from the same documentation (WMO_WIND). */
const WMO_AVERAGING: Record<string, string> = {
  tokyo: '10-minute',
  newdelhi: '3-minute',
  reunion: '10-minute',
  bom: '10-minute',
  nadi: '10-minute',
  wellington: '10-minute',
};

/** What the documentation says of each TRACK_TYPE the pipeline keeps. */
const TRACK_STATUS: Record<string, string> = {
  main: 'Best track, reanalysed',
  PROVISIONAL: 'Provisional: real-time data, replaced after reanalysis',
  'US-PROVISIONAL': 'Provisional US values: real-time data, replaced after reanalysis',
};

const DEFAULT_SEASON = 2025;
const SIX_HOURS = 6 * 3600 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One storm of public/data/cyclone-tracks.json, in the order of its `fields` list. */
type StormRow = [
  sid: string,
  name: string,
  season: number,
  basins: string,
  peakWind: number,
  peakWindSource: number,
  trackType: number,
  start: string,
  vertices: (number | null)[], // lon, lat, wind per six-hourly fix
];

interface CycloneFile {
  sourceModified: string;
  windSources: string[];
  trackTypes: string[];
  storms: StormRow[];
}

type TrackGeometry = LineString | MultiLineString;
type TrackCollection = FeatureCollection<TrackGeometry>;

interface Prepared {
  /** One line per storm, for the faint all-seasons layer. */
  all: TrackCollection;
  bySeason: Map<number, number[]>;
}

interface State {
  season: number;
  allSeasons: boolean;
  minPeak: number;
  basin: string;
}

const EMPTY: TrackCollection = { type: 'FeatureCollection', features: [] };
const preparedByFile = new WeakMap<CycloneFile, Prepared>();

const COLOR_BY_PEAK = [
  'step',
  ['get', 'pk'],
  SCALE[0].color,
  ...SCALE.slice(1).flatMap((s) => [s.min, s.color]),
] as unknown as ExpressionSpecification;

/** Line width from the wind along the track; 0 stands in where the source gives no wind. */
function widthByWind(extra = 0): ExpressionSpecification {
  const wind: ExpressionSpecification = ['coalesce', ['get', 'w'], 0];
  const at = (scale: number): ExpressionSpecification => [
    'interpolate',
    ['linear'],
    wind,
    0, 0.7 * scale + extra,
    34, 1.0 * scale + extra,
    64, 1.7 * scale + extra,
    137, 3.6 * scale + extra,
    185, 4.8 * scale + extra,
  ];
  return ['interpolate', ['linear'], ['zoom'], 1, at(0.8), 4, at(1.3), 7, at(2.2)];
}

function readState(controls: ControlValues): State {
  return {
    season: Number(controls.season ?? DEFAULT_SEASON),
    allSeasons: Boolean(controls.allSeasons ?? true),
    minPeak: Number(controls.minStrength ?? 34),
    basin: String(controls.basin ?? 'all'),
  };
}

/** Strength and basin test, the same one the all-seasons layer filter applies. */
function passes(storm: StormRow, state: State): boolean {
  if (storm[4] < state.minPeak) return false;
  return state.basin === 'all' || storm[3].split(' ').includes(state.basin);
}

/** The fewer tracks pass the filters, the less they pile up and the stronger each can be drawn. */
function backdropOpacity(count: number): ExpressionSpecification {
  const base = count > 2000 ? 0.2 : count > 500 ? 0.3 : count > 100 ? 0.42 : 0.6;
  return ['interpolate', ['linear'], ['zoom'], 1, base, 5, Math.min(0.8, base * 1.6)];
}

function backdropFilter(state: State): FilterSpecification {
  const strength: ExpressionSpecification = ['>=', ['get', 'pk'], state.minPeak];
  if (state.basin === 'all') return strength;
  return ['all', strength, ['in', state.basin, ['get', 'b']]];
}

/**
 * Longitudes are stored in -180..180, so a storm that crosses the date line
 * jumps by about 360 degrees between two fixes. Cut the line there and end both
 * pieces on the date line, at the latitude where the track crosses it.
 */
function splitAtDateLine(points: [number, number][]): [number, number][][] {
  const parts: [number, number][][] = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (Math.abs(b[0] - a[0]) > 180) {
      const edge = a[0] > 0 ? 180 : -180;
      const unwrapped = b[0] + (a[0] > 0 ? 360 : -360);
      const t = (edge - a[0]) / (unwrapped - a[0]);
      const lat = a[1] + t * (b[1] - a[1]);
      parts[parts.length - 1].push([edge, lat]);
      parts.push([[-edge, lat]]);
    }
    parts[parts.length - 1].push(b);
  }
  return parts;
}

function toGeometry(points: [number, number][]): TrackGeometry {
  const parts = splitAtDateLine(points);
  return parts.length === 1
    ? { type: 'LineString', coordinates: parts[0] }
    : { type: 'MultiLineString', coordinates: parts };
}

function pointAt(vertices: (number | null)[], k: number): [number, number] {
  return [vertices[k * 3] as number, vertices[k * 3 + 1] as number];
}

function prepare(file: CycloneFile): Prepared {
  const cached = preparedByFile.get(file);
  if (cached) return cached;

  const bySeason = new Map<number, number[]>();
  const features: Feature<TrackGeometry>[] = file.storms.map((storm, i) => {
    const season = bySeason.get(storm[2]);
    if (season) season.push(i);
    else bySeason.set(storm[2], [i]);

    const points: [number, number][] = [];
    for (let k = 0; k < storm[8].length / 3; k++) points.push(pointAt(storm[8], k));
    return {
      type: 'Feature',
      geometry: toGeometry(points),
      properties: { i, pk: storm[4], b: storm[3] },
    };
  });

  const prepared: Prepared = { all: { type: 'FeatureCollection', features }, bySeason };
  preparedByFile.set(file, prepared);
  return prepared;
}

/** One feature per six-hour step, so the line can change width with the wind. */
function segmentsOf(file: CycloneFile, i: number): Feature<TrackGeometry>[] {
  const storm = file.storms[i];
  const vertices = storm[8];
  const steps = vertices.length / 3 - 1;
  const features: Feature<TrackGeometry>[] = [];
  for (let k = 0; k < steps; k++) {
    const from = vertices[k * 3 + 2];
    const to = vertices[k * 3 + 5];
    const w = from === null ? to : to === null ? from : Math.max(from, to);
    features.push({
      type: 'Feature',
      geometry: toGeometry([pointAt(vertices, k), pointAt(vertices, k + 1)]),
      properties: { i, k, pk: storm[4], b: storm[3], w },
    });
  }
  return features;
}

function seasonStorms(file: CycloneFile, prepared: Prepared, state: State): number[] {
  return (prepared.bySeason.get(state.season) ?? []).filter((i) => passes(file.storms[i], state));
}

function categoryOf(peak: number) {
  return [...SCALE].reverse().find((s) => peak >= s.min) ?? SCALE[0];
}

function displayName(name: string): string {
  if (name === 'UNNAMED') return 'Unnamed storm';
  // IBTrACS joins the names different agencies gave one storm with a colon.
  return name
    .toLowerCase()
    .replace(/(^|[\s:'-])\p{L}/gu, (m) => m.toUpperCase())
    .replace(/:/g, ' / ');
}

function startMs(storm: StormRow): number {
  const [date, hour] = storm[7].split('T');
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d, Number(hour));
}

function formatDate(ms: number): string {
  const t = new Date(ms);
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}`;
}

function formatHour(ms: number): string {
  return `${String(new Date(ms).getUTCHours()).padStart(2, '0')}:00`;
}

function formatTime(ms: number): string {
  return `${formatDate(ms)}, ${formatHour(ms)} UTC`;
}

/** A six-hour step, with the date written once when it does not pass midnight. */
function formatStep(from: number, to: number): string {
  return formatDate(from) === formatDate(to)
    ? `${formatDate(from)}, ${formatHour(from)} to ${formatHour(to)} UTC`
    : `${formatTime(from)} to ${formatTime(to)}`;
}

function formatPosition([lon, lat]: [number, number]): string {
  return `${Math.abs(lat)}°${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon)}°${lon < 0 ? 'W' : 'E'}`;
}

function describeWindSource(source: string): string {
  const [column, agency] = source.split(' ');
  const averaging = column === 'USA_WIND' ? '1-minute' : WMO_AVERAGING[agency];
  const origin = agency ? `${column} (${agency})` : column;
  return averaging ? `${origin}, ${averaging} mean` : origin;
}

function describe(file: CycloneFile, i: number, step?: number): SelectedFeature {
  const storm = file.storms[i];
  const [sid, name, season, basins, peak, sourceIndex, typeIndex, , vertices] = storm;
  const fixes = vertices.length / 3;
  const first = startMs(storm);
  const category = categoryOf(peak);
  const basinNames = basins.split(' ').map((code) => BASINS[code] ?? code);
  const trackType = file.trackTypes[typeIndex];

  const properties: Record<string, string | number> = {
    'Peak wind': `${peak} kt (${category.name})`,
    'Peak wind from': describeWindSource(file.windSources[sourceIndex] ?? ''),
  };

  let strongest = -1;
  for (let k = 0; k < fixes; k++) {
    const wind = vertices[k * 3 + 2];
    if (wind !== null && (strongest < 0 || wind > (vertices[strongest * 3 + 2] as number))) strongest = k;
  }
  if (strongest >= 0) {
    properties['Strongest six-hourly fix'] =
      `${vertices[strongest * 3 + 2]} kt on ${formatTime(first + strongest * SIX_HOURS)} at ${formatPosition(pointAt(vertices, strongest))}`;
  }
  if (step !== undefined && step >= 0 && step < fixes - 1) {
    const from = vertices[step * 3 + 2];
    const to = vertices[step * 3 + 5];
    const wind =
      from === null && to === null
        ? 'no wind reported'
        : from === to
          ? `${from} kt`
          : `${from ?? 'no value'} to ${to ?? 'no value'} kt`;
    properties['Where you clicked'] =
      `${wind}, ${formatStep(first + step * SIX_HOURS, first + (step + 1) * SIX_HOURS)}`;
  }
  properties['Season'] = season;
  properties[basinNames.length > 1 ? 'Basins crossed' : 'Basin'] = basinNames.join(' → ');
  properties['First fix'] = `${formatTime(first)} at ${formatPosition(pointAt(vertices, 0))}`;
  properties['Last fix'] =
    `${formatTime(first + (fixes - 1) * SIX_HOURS)} at ${formatPosition(pointAt(vertices, fixes - 1))}`;
  properties['Tracked for'] = `${Math.round(((fixes - 1) / 4) * 100) / 100} days`;
  properties['Track status'] = TRACK_STATUS[trackType] ? `${TRACK_STATUS[trackType]} · ${trackType}` : trackType;
  properties['IBTrACS storm ID'] = sid;

  return {
    title: `${displayName(name)}, ${season} season`,
    subtitle: `${category.name} at peak · ${basinNames.join(' → ')}`,
    properties,
    citation:
      `IBTrACS v04r01, file of ${file.sourceModified}: Gahtan et al. (2024), NOAA NCEI, ` +
      'doi:10.25921/82ty-9e16; Knapp et al. (2010), doi:10.1175/2009BAMS2755.1',
    // NCEI publishes IBTrACS as basin and period files and has no page for one storm.
    // The storm's page is in the IBTrACS Browser, which NCEI's product page links to as
    // "hosted by NCICS" and which says of itself "Site contains unofficial IBTrACS data".
    url: IBTRACS_PAGE,
    links: [
      {
        label: 'This storm in the IBTrACS Browser (hosted by NCICS, unofficial data)',
        url: `https://ncics.org/ibtracs/index.php?name=v04r01-${sid}`,
      },
    ],
  };
}

export default defineView({
  id: 'cyclone-tracks',
  category: 'earth',
  order: 40,
  title: 'Tropical Cyclone Tracks Since 1980',
  shortTitle: 'Cyclone Tracks',
  badge: 'IBTrACS',
  subtitle:
    'Six-hourly tracks of 4,200 tropical storms, hurricanes and typhoons since 1980. They fill six ocean basins, none crosses the equator, and the whole South Atlantic holds three.',
  tags: ['hurricanes', 'typhoons', 'cyclones', 'storms', 'weather', 'climate', 'ibtracs', 'noaa'],
  source: {
    label: 'IBTrACS v04r01 since 1980, NOAA NCEI (Gahtan et al. 2024, doi:10.25921/82ty-9e16; Knapp et al. 2010)',
    url: 'https://doi.org/10.25921/82ty-9e16',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [-70, 6], zoom: 1.7 },
  },
  controls: [
    {
      id: 'season',
      type: 'range',
      label: 'Season',
      min: 1980,
      max: 2027,
      step: 1,
      defaultValue: DEFAULT_SEASON,
      format: (v) => String(v),
    },
    {
      id: 'allSeasons',
      type: 'toggle',
      label: 'All seasons at once, faint',
      defaultValue: true,
    },
    {
      id: 'minStrength',
      type: 'select',
      label: 'Minimum peak strength',
      defaultValue: '34',
      options: [
        { value: '34', label: 'Tropical storm and stronger (34 kt)' },
        { value: '64', label: 'Category 1 and stronger (64 kt)' },
        { value: '96', label: 'Category 3 and stronger (96 kt)' },
        { value: '137', label: 'Category 5 (137 kt)' },
      ],
    },
    {
      id: 'basin',
      type: 'select',
      label: 'Basin the track passes through',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All basins' },
        ...Object.entries(BASINS).map(([value, label]) => ({ value, label })),
      ],
    },
  ],
  legend: {
    title: 'Peak wind, Saffir–Simpson scale',
    stops: [
      ...SCALE.map((s) => ({ color: s.color, label: `${s.name} · ${s.range}` })),
      {
        color: 'transparent',
        label: 'Colour: the storm’s peak. Width: the wind along its track, thinnest where none is reported.',
      },
      {
        color: 'transparent',
        label:
          'Categories are approximate across basins. US agencies average wind over 1 minute, most others over 10, and IBTrACS does not adjust for it.',
      },
      {
        color: 'transparent',
        label:
          'The newest tracks are provisional until IBTrACS reanalyses them, usually within two years. Click a track for its status.',
      },
      {
        color: 'transparent',
        label: 'A southern-hemisphere season carries the year it ends in.',
      },
    ],
  },
  bookmarks: [
    {
      label: 'Vamei, 1.5°N off Singapore (2001)',
      description:
        'Vamei blew at 65 kt at 1.5°N on 27 December 2001. No other hurricane-strength fix in the record lies as close to the equator.',
      camera: { center: [104.4, 1.5], zoom: 4.6 },
      controls: { season: 2001, allSeasons: false, minStrength: '34', basin: 'all' },
    },
    {
      label: 'The South Atlantic’s only hurricane (2004)',
      description:
        'Three storms since 1980 in a whole ocean. This unnamed one reached 75 kt off southern Brazil in March 2004; the other two, faint, stayed at 45 kt.',
      camera: { center: [-42, -27], zoom: 3.6 },
      controls: { season: 2004, allSeasons: true, minStrength: '34', basin: 'SA' },
    },
    {
      label: 'Freddy crosses the Indian Ocean (2023)',
      description:
        'First fix at 116.6°E on 4 February 2023, last at 33.8°E, inland of the Mozambique Channel, on 14 March: 38 days, with a peak of 140 kt.',
      camera: { center: [40, -18], zoom: 3.2 },
      controls: { season: 2023, allSeasons: false, minStrength: '137', basin: 'SI' },
    },
    {
      label: 'Patricia, the strongest wind in the record (2015)',
      description:
        'Patricia reached 185 kt off the Pacific coast of Mexico on 23 October 2015. No other wind value in the record is as high.',
      camera: { center: [-104, 18], zoom: 4.6 },
      controls: { season: 2015, allSeasons: false, minStrength: '137', basin: 'EP' },
    },
    {
      label: 'Haiyan at Leyte Gulf (2013)',
      description:
        'Haiyan crossed the central Philippines on 7 and 8 November 2013 with fixes of 170 and 165 kt on either side of Leyte Gulf.',
      camera: { center: [125, 11], zoom: 4.6 },
      controls: { season: 2013, allSeasons: false, minStrength: '137', basin: 'WP' },
    },
    {
      label: 'John crosses the date line twice (1994)',
      description:
        'Thirty-one days from 93.1°W, off Central America, west to 172.9°E and back across the date line, with a peak of 150 kt.',
      camera: { center: [-175, 22], zoom: 2.4 },
      controls: { season: 1994, allSeasons: false, minStrength: '137', basin: 'EP' },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading IBTrACS storm tracks…');
    const file = await fetchCachedJson<CycloneFile>(dataUrl('cyclone-tracks.json'));
    const prepared = prepare(file);
    const mainType = file.trackTypes.indexOf('main');

    let state = readState(controls);
    let picked: number | null = null;

    const seasonData = (): TrackCollection => ({
      type: 'FeatureCollection',
      features: seasonStorms(file, prepared, state).flatMap((i) => segmentsOf(file, i)),
    });

    const countAllSeasons = () => file.storms.filter((storm) => passes(storm, state)).length;

    const report = () => {
      const shown = seasonStorms(file, prepared, state);
      const provisional = shown.filter((i) => file.storms[i][6] !== mainType).length;
      let text = `${state.season} season: ${shown.length} ${shown.length === 1 ? 'storm' : 'storms'}`;
      if (provisional > 0) text += ` (${provisional} provisional)`;
      if (state.allSeasons) text += ` · all seasons, faint: ${countAllSeasons().toLocaleString()}`;
      onStatus(text);
    };

    map.addSource(ALL_SRC, { type: 'geojson', data: prepared.all });
    map.addSource(SEASON_SRC, { type: 'geojson', data: seasonData() });
    map.addSource(PICK_SRC, { type: 'geojson', data: EMPTY });

    const round = { 'line-cap': 'round', 'line-join': 'round' } as const;

    map.addLayer({
      id: ALL_LAYER,
      type: 'line',
      source: ALL_SRC,
      filter: backdropFilter(state),
      layout: { ...round, 'line-sort-key': ['get', 'pk'], visibility: state.allSeasons ? 'visible' : 'none' },
      paint: {
        'line-color': COLOR_BY_PEAK,
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.5, 4, 0.9, 7, 1.6],
        'line-opacity': backdropOpacity(countAllSeasons()),
      },
    });

    map.addLayer({
      id: SEASON_CASING,
      type: 'line',
      source: SEASON_SRC,
      layout: round,
      paint: { 'line-color': '#020617', 'line-width': widthByWind(1.6), 'line-opacity': 0.6 },
    });

    map.addLayer({
      id: SEASON_LAYER,
      type: 'line',
      source: SEASON_SRC,
      layout: { ...round, 'line-sort-key': ['get', 'pk'] },
      paint: { 'line-color': COLOR_BY_PEAK, 'line-width': widthByWind(), 'line-opacity': 0.96 },
    });

    map.addLayer({
      id: PICK_HALO,
      type: 'line',
      source: PICK_SRC,
      layout: round,
      paint: { 'line-color': '#f8fafc', 'line-width': widthByWind(5), 'line-opacity': 0.55, 'line-blur': 2.5 },
    });

    map.addLayer({
      id: PICK_LAYER,
      type: 'line',
      source: PICK_SRC,
      layout: round,
      paint: { 'line-color': COLOR_BY_PEAK, 'line-width': widthByWind(), 'line-opacity': 1 },
    });

    report();

    const setPick = (i: number | null) => {
      picked = i;
      const source = map.getSource(PICK_SRC) as GeoJSONSource | undefined;
      source?.setData(i === null ? EMPTY : { type: 'FeatureCollection', features: segmentsOf(file, i) });
    };

    const hitAt = (e: MapMouseEvent): MapGeoJSONFeature | undefined => {
      const layers = HIT_LAYERS.filter((id) => map.getLayer(id));
      if (layers.length === 0) return undefined;
      const { x, y } = e.point;
      return map.queryRenderedFeatures(
        [
          [x - HIT_PX, y - HIT_PX],
          [x + HIT_PX, y + HIT_PX],
        ],
        { layers }
      )[0];
    };

    const handleClick = (e: MapMouseEvent) => {
      const hit = hitAt(e);
      const i = Number(hit?.properties?.i);
      if (!hit || !Number.isInteger(i) || !file.storms[i]) {
        setPick(null);
        onSelect(null);
        return;
      }
      const step = hit.properties.k;
      setPick(i);
      onSelect(describe(file, i, typeof step === 'number' ? step : undefined));
    };

    const handleMove = (e: MapMouseEvent) => {
      map.getCanvas().style.cursor = hitAt(e) ? 'pointer' : '';
    };

    map.on('click', handleClick);
    map.on('mousemove', handleMove);

    return {
      update(next) {
        const previous = state;
        state = readState(next);
        const filterChanged = state.minPeak !== previous.minPeak || state.basin !== previous.basin;

        if (filterChanged || state.season !== previous.season) {
          (map.getSource(SEASON_SRC) as GeoJSONSource | undefined)?.setData(seasonData());
        }
        if (map.getLayer(ALL_LAYER)) {
          if (filterChanged) {
            map.setFilter(ALL_LAYER, backdropFilter(state));
            map.setPaintProperty(ALL_LAYER, 'line-opacity', backdropOpacity(countAllSeasons()));
          }
          if (state.allSeasons !== previous.allSeasons) {
            map.setLayoutProperty(ALL_LAYER, 'visibility', state.allSeasons ? 'visible' : 'none');
          }
        }

        // A picked storm that the controls took off the map loses its highlight and its panel.
        if (picked !== null) {
          const storm = file.storms[picked];
          if (!passes(storm, state) || (!state.allSeasons && storm[2] !== state.season)) {
            setPick(null);
            onSelect(null);
          }
        }
        report();
      },
      cleanup() {
        map.off('click', handleClick);
        map.off('mousemove', handleMove);
        map.getCanvas().style.cursor = '';
        for (const id of [PICK_LAYER, PICK_HALO, SEASON_LAYER, SEASON_CASING, ALL_LAYER]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const id of [PICK_SRC, SEASON_SRC, ALL_SRC]) {
          if (map.getSource(id)) map.removeSource(id);
        }
      },
    };
  },
});
