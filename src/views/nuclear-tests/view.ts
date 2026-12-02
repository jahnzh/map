import type { Feature, FeatureCollection, Point } from 'geojson';
import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  MapMouseEvent,
} from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson, type ControlValues } from '../../lib/view-types';

const DOTS_SRC = 'nuclear-tests-dots-src';
const SITES_SRC = 'nuclear-tests-sites-src';
const DOTS_LAYER = 'nuclear-tests-dots';
const YEAR_RING_LAYER = 'nuclear-tests-year-ring';
const SITE_LABEL_LAYER = 'nuclear-tests-site-labels';
const LABEL_IMAGE_PREFIX = 'nuclear-tests-label-';

const FIRST_YEAR = 1945;
const LAST_YEAR = 2017;
const PLAY_STEP_MS = 550;
const PLAY_HOLD_STEPS = 5;

/**
 * Rows that share one coordinate are fanned out on a spiral: row k sits
 * FAN_STEP_KM·√k from it. Kept tight (8 km for Nevada's 427 rows) so the fan
 * covers as few rows with coordinates of their own as it can.
 */
const FAN_STEP_KM = 0.4;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const DEG = Math.PI / 180;

const REPORT_URL = 'https://www.osti.gov/etdeweb/biblio/20116443';
const REPORT_CITATION =
  'Bergkvist & Ferm, “Nuclear Explosions 1945–1998” (FOA and SIPRI, Stockholm, July 2000), as transcribed from a scan in data-is-plural/nuclear-explosions (MIT, © 2016 Jeremy Singer-Vine). The report says its locations are often approximate.';
const WIKIDATA_CITATION = 'Wikidata (CC0). The SIPRI/FOA table ends in May 1998.';

// Eight hues of one validated set. The United States and the United Kingdom share
// Nevada and Christmas Island, so they take the pair that stays furthest apart
// under colour-vision deficiency (blue and orange).
const COUNTRIES: { code: string; name: string; color: string }[] = [
  { code: 'USA', name: 'United States', color: '#338ced' },
  { code: 'USSR', name: 'Soviet Union', color: '#eb6263' },
  { code: 'FRANCE', name: 'France', color: '#00a888' },
  { code: 'UK', name: 'United Kingdom', color: '#e76624' },
  { code: 'CHINA', name: 'China', color: '#9887ef' },
  { code: 'INDIA', name: 'India', color: '#e24d8b' },
  { code: 'PAKIST', name: 'Pakistan', color: '#0aac23' },
  { code: 'PRK', name: 'North Korea', color: '#d28e05' },
];
const FALLBACK_COLOR = '#94a3b8';
const COUNTRY_COLOR: Record<string, string> = Object.fromEntries(COUNTRIES.map((c) => [c.code, c.color]));

interface TestProps {
  ds: 'sipri' | 'wikidata';
  id: string;
  date: string;
  year: number;
  time?: string;
  country: string;
  countryName: string;
  region: string;
  regionSrc: string;
  site: string;
  siteNote?: string;
  src: string;
  srcName?: string;
  mb?: number;
  ms?: number;
  depth?: number;
  yl?: number;
  yu?: number;
  y?: number;
  purpose?: string;
  purposeLabel?: string;
  pne?: number;
  name?: string;
  type?: string;
  typeLabel?: string;
  env?: 'ug' | 'ag';
  url?: string;
  noPos?: 'zero' | 'far';
  srcLat?: number;
  srcLng?: number;
  offKm?: number;
}

interface SiteProps {
  region: string;
  name: string;
  rows: number;
  located: number;
  p90Km: number;
}

interface TestRecord {
  props: TestProps;
  /** Position as the source gives it, [lng, lat]; null when the row is not drawn. */
  source: [number, number] | null;
  /** Rows that share `source`, this one included. */
  stack: number;
  /** Yield the circle is sized by, in kilotons (0 when the source gives none). */
  kt: number;
}

interface SiteLabel {
  props: SiteProps;
  position: [number, number];
  imageId: string;
  color: string;
  width: number;
  count: number;
}

interface ViewState {
  year: number;
  onlyYear: boolean;
  country: string;
  kind: string;
  play: boolean;
}

function readState(controls: ControlValues): ViewState {
  const year = Math.round(Number(controls.year ?? LAST_YEAR));
  return {
    year: Math.min(LAST_YEAR, Math.max(FIRST_YEAR, Number.isFinite(year) ? year : LAST_YEAR)),
    onlyYear: Boolean(controls.onlyYear ?? false),
    country: String(controls.country ?? 'all'),
    kind: String(controls.kind ?? 'all'),
    play: Boolean(controls.play ?? false),
  };
}

function passes(p: TestProps, year: number, state: ViewState): boolean {
  if (state.onlyYear ? p.year !== year : p.year > year) return false;
  if (state.country !== 'all' && p.country !== state.country) return false;
  if (state.kind === 'ag' || state.kind === 'ug') return p.env === state.kind;
  if (state.kind === 'pne') return p.pne === 1;
  return true;
}

/** The same test as `passes`, as a layer filter. `ringOnly` keeps the selected year alone. */
function layerFilter(year: number, state: ViewState, ringOnly: boolean): FilterSpecification {
  const clauses: ExpressionSpecification[] = [
    state.onlyYear || ringOnly ? ['==', ['get', 'year'], year] : ['<=', ['get', 'year'], year],
  ];
  if (state.country !== 'all') clauses.push(['==', ['get', 'c'], state.country]);
  if (state.kind === 'ag' || state.kind === 'ug') clauses.push(['==', ['get', 'env'], state.kind]);
  if (state.kind === 'pne') clauses.push(['==', ['get', 'pne'], 1]);
  return ['all', ...clauses];
}

/** Sunflower spiral: row k of a stack, earliest first, sits FAN_STEP_KM·√k from the shared coordinate. */
function fanPosition(center: [number, number], k: number): [number, number] {
  if (k === 0) return center;
  const r = FAN_STEP_KM * Math.sqrt(k);
  const angle = k * GOLDEN_ANGLE;
  const [lng, lat] = center;
  return [
    lng + (r * Math.sin(angle)) / (111.32 * Math.cos(lat * DEG)),
    lat + (r * Math.cos(angle)) / 110.574,
  ];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function formatKt(kt: number): string {
  if (kt >= 1000) return `${(kt / 1000).toLocaleString('en', { maximumFractionDigits: 2 })} Mt (${kt.toLocaleString('en')} kt)`;
  return `${kt.toLocaleString('en', { maximumFractionDigits: 4 })} kt`;
}

function formatCoordinate(lat: number, lng: number): string {
  const text = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
  return `${text(Math.abs(lat))}° ${lat >= 0 ? 'N' : 'S'}, ${text(Math.abs(lng))}° ${lng >= 0 ? 'E' : 'W'}`;
}

function describeYield(p: TestProps): string {
  if (p.ds === 'wikidata') return p.y ? `about ${formatKt(p.y)} (one estimate, from Wikidata)` : 'not given by Wikidata';
  if (p.yu) {
    if (!p.yl) return `up to ${formatKt(p.yu)} (no lower estimate)`;
    if (p.yl === p.yu) return `up to ${formatKt(p.yu)} (lower estimate the same)`;
    return `up to ${formatKt(p.yu)} (lower estimate ${formatKt(p.yl)})`;
  }
  if (p.yl) return `at least ${formatKt(p.yl)} (no upper estimate in the source)`;
  return 'not given in the source (0 or blank)';
}

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
}

const LABEL_SCALE = 2;
const LABEL_HEIGHT = 20;
const LABEL_NAME_FONT = '600 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const LABEL_COUNT_FONT = '700 11.5px ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/**
 * Site labels are drawn to a canvas and used as icons, because two of the six
 * basemaps (satellite, ocean) carry no glyphs and a third serves other fonts,
 * so a text layer would fail there.
 */
function createLabelPainter() {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const measure = (name: string, maxCount: number): number => {
    ctx.font = LABEL_NAME_FONT;
    const nameWidth = ctx.measureText(name).width;
    ctx.font = LABEL_COUNT_FONT;
    const countWidth = ctx.measureText('8'.repeat(maxCount.toLocaleString('en').length)).width;
    return Math.ceil(3 + 7 + nameWidth + 7 + countWidth + 7);
  };

  const paint = (name: string, count: number, width: number, color: string): ImageData => {
    canvas.width = width * LABEL_SCALE;
    canvas.height = LABEL_HEIGHT * LABEL_SCALE;
    ctx.setTransform(LABEL_SCALE, 0, 0, LABEL_SCALE, 0, 0);
    ctx.clearRect(0, 0, width, LABEL_HEIGHT);

    ctx.beginPath();
    ctx.roundRect(0.5, 0.5, width - 1, LABEL_HEIGHT - 1, 5);
    ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 3.5, LABEL_HEIGHT);
    ctx.restore();

    ctx.textBaseline = 'middle';
    ctx.font = LABEL_NAME_FONT;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(name, 10, LABEL_HEIGHT / 2 + 0.5);
    ctx.font = LABEL_COUNT_FONT;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(count.toLocaleString('en'), width - 7, LABEL_HEIGHT / 2 + 0.5);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  };

  return { measure, paint };
}

const FULL_RECORD = { year: LAST_YEAR, onlyYear: false, country: 'all', kind: 'all', play: false };

export default defineView({
  id: 'nuclear-tests',
  category: 'society',
  order: 38,
  title: 'Every Nuclear Detonation, 1945–2017',
  shortTitle: 'Nuclear Tests',
  badge: '2,057 Blasts',
  subtitle:
    '2,057 nuclear explosions by eight countries, year by year: 928 at the Nevada Test Site, 455 at Semipalatinsk in Kazakhstan, and 178 in 1962 alone.',
  tags: ['nuclear', 'weapons', 'tests', 'cold war', 'history', 'atomic', 'sipri', 'time-series'],
  source: {
    label: 'SIPRI/FOA “Nuclear Explosions 1945–1998” via data-is-plural (MIT © 2016 Jeremy Singer-Vine) · Wikidata (CC0)',
    url: 'https://github.com/data-is-plural/nuclear-explosions',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [-150, 26], zoom: 1.9, pitch: 0 },
  },
  controls: [
    {
      id: 'year',
      type: 'range',
      label: 'Year',
      min: FIRST_YEAR,
      max: LAST_YEAR,
      step: 1,
      defaultValue: LAST_YEAR,
      format: (v) => String(Math.round(v)),
    },
    {
      id: 'onlyYear',
      type: 'toggle',
      label: 'Only the selected year (off: every year up to it)',
      defaultValue: false,
    },
    {
      id: 'country',
      type: 'select',
      label: 'Testing country',
      defaultValue: 'all',
      options: [{ value: 'all', label: 'All eight countries' }, ...COUNTRIES.map((c) => ({ value: c.code, label: c.name }))],
    },
    {
      id: 'kind',
      type: 'select',
      label: 'Kind of explosion',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All' },
        { value: 'ag', label: 'Above ground (air, surface, water, space)' },
        { value: 'ug', label: 'Underground' },
        { value: 'pne', label: '“Peaceful” nuclear explosions' },
      ],
    },
    {
      id: 'play',
      type: 'toggle',
      label: 'Auto-advance the year',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Testing Country · Circle Area = Yield',
    stops: [
      { color: '#338ced', label: 'United States (1,032)' },
      { color: '#eb6263', label: 'Soviet Union (714)' },
      { color: '#00a888', label: 'France (210)' },
      { color: '#e76624', label: 'United Kingdom (45)' },
      { color: '#9887ef', label: 'China (45)' },
      { color: '#e24d8b', label: 'India (3)' },
      { color: '#0aac23', label: 'Pakistan (2)' },
      { color: '#d28e05', label: 'North Korea (6)' },
      { color: '#ffffff', label: 'White ring: detonated in the selected year' },
      {
        color: '#64748b',
        label: 'Size is the source’s upper yield estimate: read it as “up to”. Two Novaya Zemlya rows read up to 50 Mt.',
      },
      {
        color: '#64748b',
        label:
          'Positions are approximate and rounded in the source, often to a whole degree: 427 Nevada rows share exactly 37.0° N, 116.0° W. Rows that share a coordinate are fanned out around it, earliest in the middle. The fan is a drawing aid, not a location.',
      },
      {
        color: '#64748b',
        label:
          '30 rows are counted but not drawn: 24 have no coordinates in the source, 6 are printed 370 to 7,600 km from the site named in the same row.',
      },
      {
        color: '#64748b',
        label:
          'Table: Bergkvist & Ferm, “Nuclear Explosions 1945–1998” (FOA and SIPRI, 2000), transcribed from a scan by data-is-plural (MIT), so it may hold transcription errors. North Korea 2006–2017: Wikidata (CC0).',
      },
    ],
  },
  bookmarks: [
    {
      label: 'Nevada Test Site',
      description:
        '928 detonations, 904 American and 24 British. 427 rows carry one rounded coordinate and are drawn as a fan.',
      camera: { center: [-116.2, 37.08], zoom: 8.6 },
      controls: FULL_RECORD,
    },
    {
      label: 'Semipalatinsk, Kazakhstan',
      description:
        '455 Soviet detonations from 29 Aug 1949 to 19 Oct 1989. 177 rows share 50.0° N, 78.0° E and are drawn as a fan.',
      camera: { center: [78.35, 50.0], zoom: 6.9 },
      controls: FULL_RECORD,
    },
    {
      label: 'Novaya Zemlya',
      description:
        '130 Soviet detonations in the Arctic, among them the largest ever: up to 50 Mt on 30 Oct 1961 at 73.8° N, 53.5° E.',
      camera: { center: [55.0, 73.0], zoom: 4.4 },
      controls: FULL_RECORD,
    },
    {
      label: 'Mururoa and Fangataufa',
      description:
        '193 French detonations in Polynesia (177 Mururoa, 14 Fangataufa, 2 dropped west of Mururoa), after 17 in Algeria.',
      camera: { center: [-138.95, -22.03], zoom: 8.3 },
      controls: FULL_RECORD,
    },
    {
      label: 'Enewetak and Bikini',
      description:
        '66 American detonations on two atolls, 43 at Enewetak and 23 at Bikini, including BRAVO at 15 Mt on 28 Feb 1954.',
      camera: { center: [163.7, 11.2], zoom: 6.2 },
      controls: FULL_RECORD,
    },
    {
      label: 'Maralinga, Emu and Montebello',
      description: '12 British detonations in Australia, 1952 to 1957: 7 at Maralinga, 3 at Montebello, 2 at Emu.',
      camera: { center: [124.0, -26.0], zoom: 4.2 },
      controls: FULL_RECORD,
    },
  ],
  async mount(map, controls, onSelect, onStatus, setControls) {
    onStatus('Loading the SIPRI/FOA table of nuclear explosions…');

    const [tests, sites] = await Promise.all([
      fetchCachedJson<FeatureCollection<Point | null, TestProps>>(dataUrl('nuclear-tests.geojson')),
      fetchCachedJson<FeatureCollection<Point, SiteProps>>(dataUrl('nuclear-test-sites.geojson')),
    ]);

    // ── Records, and the fan for rows that share one source coordinate ───────
    const records: TestRecord[] = tests.features.map((f) => {
      const p = f.properties;
      const source = f.geometry ? ([f.geometry.coordinates[0], f.geometry.coordinates[1]] as [number, number]) : null;
      return { props: p, source, stack: 1, kt: p.yu ?? p.yl ?? p.y ?? 0 };
    });

    const stacks = new Map<string, number[]>();
    records.forEach((rec, index) => {
      if (!rec.source) return;
      const key = `${rec.source[0]}|${rec.source[1]}`;
      const members = stacks.get(key);
      if (members) members.push(index);
      else stacks.set(key, [index]);
    });

    const dotFeatures: Feature<Point>[] = [];
    for (const members of stacks.values()) {
      // The file is in date order, so the fan fills from the middle outwards.
      members.forEach((index, k) => {
        const rec = records[index];
        rec.stack = members.length;
        const p = rec.props;
        dotFeatures.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: fanPosition(rec.source as [number, number], k) },
          properties: { i: index, year: p.year, c: p.country, env: p.env ?? '', pne: p.pne ?? 0, kt: rec.kt },
        });
      });
    }

    // ── Site labels: one per compact test site, placed under its largest stack ─
    const byRegion = new Map<string, TestRecord[]>();
    for (const rec of records) {
      const list = byRegion.get(rec.props.region);
      if (list) list.push(rec);
      else byRegion.set(rec.props.region, [rec]);
    }

    const painter = createLabelPainter();
    const labels: SiteLabel[] = sites.features.map((f, index) => {
      const members = byRegion.get(f.properties.region) ?? [];
      // Under the coordinate most of the site's own rows share, below its fan;
      // a site whose rows all differ is labelled at their median.
      let anchor: [number, number] = [f.geometry.coordinates[0], f.geometry.coordinates[1]];
      let fanRadiusKm = 0;
      let mostShared = 1;
      const ownStacks = new Map<string, number>();
      for (const rec of members) {
        if (!rec.source) continue;
        const key = `${rec.source[0]}|${rec.source[1]}`;
        const own = (ownStacks.get(key) ?? 0) + 1;
        ownStacks.set(key, own);
        if (own > mostShared) {
          mostShared = own;
          anchor = rec.source;
          fanRadiusKm = FAN_STEP_KM * Math.sqrt(rec.stack - 1);
        }
      }
      const byCountry = new Map<string, number>();
      for (const rec of members) byCountry.set(rec.props.country, (byCountry.get(rec.props.country) ?? 0) + 1);
      const leading = [...byCountry.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
      return {
        props: f.properties,
        position: [anchor[0], anchor[1] - fanRadiusKm / 110.574],
        imageId: `${LABEL_IMAGE_PREFIX}${index}`,
        color: COUNTRY_COLOR[leading] ?? FALLBACK_COLOR,
        width: painter ? painter.measure(f.properties.name, f.properties.rows) : 0,
        count: -1,
      };
    });

    const siteCollection = (): FeatureCollection<Point> => ({
      type: 'FeatureCollection',
      features: labels.map((label, index) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: label.position },
        properties: { s: index, img: label.imageId, count: Math.max(0, label.count) },
      })),
    });

    let state = readState(controls);
    let shownYear = state.year;
    let timerId: number | null = null;
    let holdSteps = 0;

    if (painter) {
      for (const label of labels) {
        if (map.hasImage(label.imageId)) map.removeImage(label.imageId);
        map.addImage(label.imageId, painter.paint(label.props.name, 0, label.width, label.color), {
          pixelRatio: LABEL_SCALE,
        });
      }
    }

    map.addSource(DOTS_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: dotFeatures } });
    map.addSource(SITES_SRC, { type: 'geojson', data: siteCollection() });

    const radius = (base: number, perRootKt: number, extra: number): ExpressionSpecification => [
      '+',
      base + extra,
      ['*', perRootKt, ['sqrt', ['get', 'kt']]],
    ];
    const radiusByZoom = (extra: number): ExpressionSpecification => [
      'interpolate',
      ['linear'],
      ['zoom'],
      1.5, radius(1.7, 0.1, extra),
      5, radius(2.3, 0.16, extra),
      9, radius(3.2, 0.24, extra),
    ];
    const countryColor: ExpressionSpecification = [
      'match',
      ['get', 'c'],
      ...COUNTRIES.flatMap((c) => [c.code, c.color]),
      FALLBACK_COLOR,
    ] as unknown as ExpressionSpecification;

    map.addLayer({
      id: DOTS_LAYER,
      type: 'circle',
      source: DOTS_SRC,
      filter: layerFilter(shownYear, state, false),
      layout: { 'circle-sort-key': ['-', 0, ['get', 'kt']] },
      paint: {
        'circle-radius': radiusByZoom(0),
        'circle-color': countryColor,
        'circle-opacity': ['interpolate', ['linear'], ['get', 'kt'], 0, 0.85, 150, 0.75, 1000, 0.45, 10000, 0.26, 50000, 0.18],
        'circle-stroke-color': ['case', ['>=', ['get', 'kt'], 500], countryColor, 'rgba(6, 10, 20, 0.75)'],
        // The dark ring separates neighbours once a fan opens up, near zoom 8.
        // Further out a site's dots share a few pixels and the rings would only blacken them.
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 7.5, ['case', ['>=', ['get', 'kt'], 500], 0.8, 0], 9, 0.8],
        'circle-stroke-opacity': 0.9,
      },
    });

    map.addLayer({
      id: YEAR_RING_LAYER,
      type: 'circle',
      source: DOTS_SRC,
      filter: layerFilter(shownYear, state, true),
      layout: { visibility: state.onlyYear ? 'none' : 'visible' },
      paint: {
        'circle-radius': radiusByZoom(1.4),
        'circle-color': 'rgba(255, 255, 255, 0)',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.4,
        'circle-stroke-opacity': 0.95,
      },
    });

    if (painter) {
      map.addLayer({
        id: SITE_LABEL_LAYER,
        type: 'symbol',
        source: SITES_SRC,
        filter: ['>', ['get', 'count'], 0],
        layout: {
          'icon-image': ['get', 'img'],
          'icon-anchor': 'top',
          'icon-offset': [0, 7],
          'icon-padding': 3,
          'icon-allow-overlap': false,
          'symbol-sort-key': ['-', 0, ['get', 'count']],
        },
      });
    }

    // ── Apply the controls ───────────────────────────────────────────────────
    const apply = () => {
      if (map.getLayer(DOTS_LAYER)) map.setFilter(DOTS_LAYER, layerFilter(shownYear, state, false));
      if (map.getLayer(YEAR_RING_LAYER)) {
        map.setFilter(YEAR_RING_LAYER, layerFilter(shownYear, state, true));
        map.setLayoutProperty(YEAR_RING_LAYER, 'visibility', state.onlyYear ? 'none' : 'visible');
      }

      let shown = 0;
      let inYear = 0;
      let notDrawn = 0;
      const perRegion = new Map<string, number>();
      for (const rec of records) {
        if (!passes(rec.props, shownYear, state)) continue;
        shown++;
        if (rec.props.year === shownYear) inYear++;
        if (!rec.source) notDrawn++;
        perRegion.set(rec.props.region, (perRegion.get(rec.props.region) ?? 0) + 1);
      }

      let labelsChanged = false;
      for (const label of labels) {
        const count = perRegion.get(label.props.region) ?? 0;
        if (count === label.count) continue;
        label.count = count;
        labelsChanged = true;
        if (painter && count > 0 && map.hasImage(label.imageId)) {
          map.updateImage(label.imageId, painter.paint(label.props.name, count, label.width, label.color));
        }
      }
      if (labelsChanged) (map.getSource(SITES_SRC) as GeoJSONSource | undefined)?.setData(siteCollection());

      const span = state.onlyYear
        ? `${shownYear}: ${plural(shown, 'detonation', 'detonations')}`
        : `${FIRST_YEAR}–${shownYear}: ${plural(shown, 'detonation', 'detonations')}, ${inYear.toLocaleString('en')} of them in ${shownYear}`;
      const missing = notDrawn > 0 ? ` · ${notDrawn} counted but not drawn (no usable coordinates in the source)` : '';
      onStatus(`${timerId !== null ? '▶ ' : ''}${span}${missing}`);
    };

    // While the year auto-advances the slider follows it. `update` then sees the year
    // the map already shows and changes nothing; any other year is the visitor's.
    const tick = () => {
      if (shownYear >= LAST_YEAR) {
        holdSteps++;
        if (holdSteps < PLAY_HOLD_STEPS) return;
        holdSteps = 0;
        shownYear = FIRST_YEAR;
      } else {
        shownYear++;
      }
      setControls({ year: shownYear });
      apply();
    };
    const startPlay = () => {
      if (timerId !== null) return;
      holdSteps = 0;
      shownYear = state.year < LAST_YEAR ? state.year : FIRST_YEAR;
      setControls({ year: shownYear });
      timerId = window.setInterval(tick, PLAY_STEP_MS);
    };
    const stopPlay = () => {
      if (timerId !== null) window.clearInterval(timerId);
      timerId = null;
      shownYear = state.year;
    };

    if (state.play) startPlay();
    apply();

    // ── Inspector ────────────────────────────────────────────────────────────
    const selectTest = (rec: TestRecord) => {
      const p = rec.props;
      const properties: Record<string, string | number> = {
        'Date (GMT)': p.time ? `${formatDate(p.date)}, ${p.time}` : formatDate(p.date),
        'Tested by': p.countryName,
        Site: p.site,
      };
      if (p.ds === 'sipri' && p.regionSrc !== p.site) {
        properties['Region in the table'] =
          p.regionSrc === p.region ? p.regionSrc : `${p.regionSrc} (a misspelling or variant of ${p.region})`;
      }
      if (p.siteNote) properties['Site note'] = p.siteNote;
      if (p.typeLabel) properties.Type = p.ds === 'sipri' ? `${p.typeLabel} (${p.type})` : p.typeLabel;
      if (p.purposeLabel) {
        properties.Purpose = p.purposeLabel === p.purpose ? p.purposeLabel : `${p.purposeLabel} (${p.purpose})`;
      }
      properties.Yield = describeYield(p);
      if (p.depth !== undefined) {
        properties[p.depth > 0 ? 'Depth' : 'Height of burst'] = `${Math.abs(p.depth)} km`;
      }
      if (p.mb !== undefined || p.ms !== undefined) {
        properties['Seismic magnitude'] = [
          p.mb !== undefined ? `body wave ${p.mb}` : '',
          p.ms !== undefined ? `surface wave ${p.ms}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
      }
      if (p.ds === 'sipri') properties['Reported by'] = p.srcName ? `${p.srcName} (${p.src})` : p.src;
      if (rec.source) {
        const where = formatCoordinate(rec.source[1], rec.source[0]);
        properties['Position in the source'] =
          rec.stack > 1 ? `${where}, shared by ${rec.stack} rows and drawn fanned out around it` : where;
      }
      properties[p.ds === 'sipri' ? 'ID in the table' : 'Wikidata item'] = p.id;

      onSelect({
        title: p.name ?? 'Unnamed detonation',
        subtitle: `${formatDate(p.date)} · ${p.countryName} · ${p.site}`,
        properties,
        citation: p.ds === 'sipri' ? REPORT_CITATION : WIKIDATA_CITATION,
        url: p.ds === 'sipri' ? REPORT_URL : p.url,
      });
    };

    const selectSite = (label: SiteLabel) => {
      const all = byRegion.get(label.props.region) ?? [];
      const shown = all.filter((rec) => passes(rec.props, shownYear, state)).sort((a, b) => a.props.date.localeCompare(b.props.date));
      const byCountry = new Map<string, number>();
      for (const rec of shown) byCountry.set(rec.props.countryName, (byCountry.get(rec.props.countryName) ?? 0) + 1);
      const largest = shown.reduce<TestRecord | null>((best, rec) => (rec.kt > (best?.kt ?? 0) ? rec : best), null);
      const zero = all.filter((rec) => rec.props.noPos === 'zero').length;
      const far = all.filter((rec) => rec.props.noPos === 'far').length;
      const stacked = all.reduce((most, rec) => Math.max(most, rec.source ? rec.stack : 0), 0);

      const properties: Record<string, string | number> = {
        'Shown now': plural(shown.length, 'detonation', 'detonations'),
        'By country': [...byCountry.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([name, n]) => `${name} ${n.toLocaleString('en')}`)
          .join(' · '),
      };
      if (shown.length > 0) {
        properties['First and last'] = `${formatDate(shown[0].props.date)} – ${formatDate(shown[shown.length - 1].props.date)}`;
      }
      if (largest) {
        const p = largest.props;
        const size = p.ds === 'wikidata' ? `about ${formatKt(largest.kt)}` : `${p.yu ? 'up to' : 'at least'} ${formatKt(largest.kt)}`;
        properties.Largest = `${p.name ?? 'unnamed'}, ${formatDate(p.date)}: ${size}`;
      }
      properties['In the full record'] = `${plural(all.length, 'row', 'rows')}, ${FIRST_YEAR}–${LAST_YEAR}`;
      if (stacked > 1) properties['Largest stack'] = `${stacked} rows share one coordinate and are drawn as a fan`;
      if (zero > 0) properties['No coordinates'] = `${plural(zero, 'row has', 'rows have')} 0, 0 in the table: counted here, not drawn`;
      if (far > 0) {
        properties['Printed elsewhere'] = `${plural(far, 'row is', 'rows are')} printed over 300 km from this site: counted here, not drawn`;
      }

      const wikidata = all.length > 0 && all.every((rec) => rec.props.ds === 'wikidata');
      onSelect({
        title: label.props.name,
        subtitle: `Test site · ${plural(shown.length, 'detonation', 'detonations')} with the current controls`,
        properties,
        citation: wikidata ? WIKIDATA_CITATION : REPORT_CITATION,
        url: wikidata ? undefined : REPORT_URL,
      });
    };

    const hitLayers = () => [SITE_LABEL_LAYER, DOTS_LAYER].filter((id) => map.getLayer(id));
    const hitAt = (e: MapMouseEvent) => {
      const layers = hitLayers();
      if (layers.length === 0) return undefined;
      const pad = 3;
      return map.queryRenderedFeatures(
        [
          [e.point.x - pad, e.point.y - pad],
          [e.point.x + pad, e.point.y + pad],
        ],
        { layers }
      )[0];
    };

    const handleClick = (e: MapMouseEvent) => {
      const hit = hitAt(e);
      if (!hit) return;
      if (hit.layer.id === SITE_LABEL_LAYER) {
        const label = labels[Number(hit.properties?.s)];
        if (label) selectSite(label);
        return;
      }
      const rec = records[Number(hit.properties?.i)];
      if (rec) selectTest(rec);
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
        if (state.play && !previous.play) {
          startPlay();
        } else if (!state.play) {
          stopPlay();
        } else if (state.year !== shownYear) {
          // Still playing, and not the year playback put on the slider: the visitor
          // moved it, and that is where playback carries on from.
          holdSteps = 0;
          shownYear = state.year;
        }
        apply();
      },
      cleanup() {
        if (timerId !== null) window.clearInterval(timerId);
        timerId = null;
        map.off('click', handleClick);
        map.off('mousemove', handleMove);
        map.getCanvas().style.cursor = '';
        for (const id of [SITE_LABEL_LAYER, YEAR_RING_LAYER, DOTS_LAYER]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const id of [SITES_SRC, DOTS_SRC]) {
          if (map.getSource(id)) map.removeSource(id);
        }
        for (const label of labels) {
          if (map.hasImage(label.imageId)) map.removeImage(label.imageId);
        }
      },
    };
  },
});
