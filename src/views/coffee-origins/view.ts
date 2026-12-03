import type { Feature, FeatureCollection, Polygon } from 'geojson';
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap, MapMouseEvent, PointLike } from 'maplibre-gl';
import { onDarkImagery } from '../../lib/basemaps';
import { dataUrl, defineView, fetchCachedJson, type ControlValues, type SelectedFeature } from '../../lib/view-types';

// ── Data files written by pipelines/build_coffee_origins.py ──────────────────────────────────────────────

interface SourceInfo {
  key: string;
  label: string;
  licence: string;
  url: string;
}

/** Rows of [lon, lat, ha, source index]: the belt (0.1° cells) and the mapped fields (0.01° cells). */
interface GridFile {
  meta: { sources: SourceInfo[]; cellDeg: number; minHa: number; unit: string };
  rows: [number, number, number, number][];
}

type CountRow = [
  lon: number,
  lat: number,
  count: number,
  ha: number | null,
  code: string,
  name: string,
  parent: string,
  s: 0 | 1,
  ara: number | null,
  can: number | null,
  gn: number,
];

interface CountsFile {
  meta: { sources: SourceInfo[]; definitions: Record<string, string> };
  rows: CountRow[];
}

// ── Colours: two families, one for the model, one for what was mapped on the ground ─────────────────────

/** Modelled from statistics (CROPGRIDS): warm amber. */
const BELT = ['#7c2d12', '#c2410c', '#f59e0b', '#fde68a'];
/** Mapped on the ground (OpenStreetMap, SDPT, Hawaii survey): green. */
const FIELD = ['#065f46', '#059669', '#34d399', '#bbf7d0'];
const FIELD_LINE = '#10b981';

const KIND_COLOR: Record<string, string> = {
  farm: '#e879f9',
  mill: '#38bdf8',
  processing: '#a78bfa',
  coop: '#f8fafc',
};
const KIND_LABEL: Record<string, string> = {
  farm: 'Farm or estate',
  mill: 'Mill or washing station',
  processing: 'Coffee processing site',
  coop: 'Cooperative or growers’ association',
};
const COUNT_COLOR = '#818cf8';

const SOURCE_LABEL: Record<string, string> = {
  osm: 'OpenStreetMap (© OpenStreetMap contributors, ODbL)',
  geonames: 'GeoNames (CC BY 4.0)',
  rwanda: 'Macchiavello & Morjaria, Rwanda replication data (CC0)',
  denue: 'Fuente: INEGI, DENUE, noviembre 2026',
  wikidata: 'Wikidata (CC0)',
  panama: 'Fundación Circuito del Café and Esri Panamá',
  hawaii: 'State of Hawaii, Agricultural Land Use Baseline 2020 (Perroy & Collier 2021)',
};

const HAWAII_LAYER = 'https://geodata.hawaii.gov/arcgis/rest/services/LandUseLandCover/MapServer/19';
const SIDRA_CALL = (code: string) =>
  `https://apisidra.ibge.gov.br/values/t/6955/n6/${code}/v/9504,10079/p/2017/c829/46302/c227/111647,111648/c218/46502/c12517/113601`;
const INEI_PAGE =
  'https://www.datosabiertos.gob.pe/dataset/censo-nacional-agropecuario-cenagro-2012-instituto-nacional-de-estad%C3%ADstica-e-inform%C3%A1tica';

// ── Layer ids ───────────────────────────────────────────────────────────────────────────────────────────

const P = 'coffee-origins';
const SRC = {
  beltPts: `${P}-belt-pts`,
  beltCells: `${P}-belt-cells`,
  fieldPts: `${P}-field-pts`,
  fieldCells: `${P}-field-cells`,
  plots: `${P}-plots`,
  places: `${P}-places`,
  counts: `${P}-counts`,
};
const L = {
  beltHeat: `${P}-belt-heat`,
  beltCells: `${P}-belt-cells`,
  fieldDots: `${P}-field-dots`,
  fieldCells: `${P}-field-cells`,
  plotFill: `${P}-plot-fill`,
  plotLine: `${P}-plot-line`,
  counts: `${P}-counts`,
  places: `${P}-places`,
  placeLabels: `${P}-place-labels`,
};
const BELT_LAYERS = [L.beltHeat, L.beltCells];
const FIELD_LAYERS = [L.fieldDots, L.fieldCells, L.plotFill, L.plotLine];
const PLACE_LAYERS = [L.places, L.placeLabels];
const COUNT_LAYERS = [L.counts];
const ALL_LAYERS = [...BELT_LAYERS, ...FIELD_LAYERS, ...COUNT_LAYERS, ...PLACE_LAYERS];

// ── Building features from the rows ─────────────────────────────────────────────────────────────────────

function square(lon: number, lat: number, half: number): Polygon {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [lon - half, lat - half],
        [lon + half, lat - half],
        [lon + half, lat + half],
        [lon - half, lat + half],
        [lon - half, lat - half],
      ],
    ],
  };
}

function gridFeatures(grid: GridFile, asCells: boolean): FeatureCollection {
  const half = grid.meta.cellDeg / 2;
  return {
    type: 'FeatureCollection',
    features: grid.rows.map(([lon, lat, ha, s], i): Feature => ({
      type: 'Feature',
      id: i,
      geometry: asCells ? square(lon, lat, half) : { type: 'Point', coordinates: [lon, lat] },
      properties: { ha, s: grid.meta.sources[s].key, lon, lat },
    })),
  };
}

function countFeatures(counts: CountsFile, metric: string): FeatureCollection {
  const features: Feature[] = [];
  counts.rows.forEach((r, i) => {
    const value = metric === 'ha' ? r[3] : r[2];
    if (value === null || value <= 0) return; // hectares withheld by IBGE: no circle
    features.push({
      type: 'Feature',
      id: i,
      geometry: { type: 'Point', coordinates: [r[0], r[1]] },
      properties: { i, v: value, s: r[7] },
    });
  });
  return { type: 'FeatureCollection', features };
}

function placeFilter(kind: string): ExpressionSpecification | null {
  return kind === 'all' ? null : ['==', ['get', 'k'], kind];
}

const fmt = (n: number) => n.toLocaleString('en-US');

// ── Inspector ───────────────────────────────────────────────────────────────────────────────────────────

function placeSelection(p: Record<string, unknown>): SelectedFeature {
  const s = String(p.s);
  const props: Record<string, string> = { Type: String(p.t) };
  if (p.cc) props.Country = String(p.cc);
  if (p.m) props['Municipality or district'] = String(p.m);
  if (p.a1) props.State = String(p.a1);
  if (p.y) props['First year of operation (dataset’s “year of operation”)'] = String(p.y);
  if (p.own) props.Ownership = String(p.own);
  if (p.tag) props['Selected by'] = p.tag === 'name' ? 'its name (name search)' : `tag ${String(p.tag)}`;
  if (p.ref) props['Record'] = String(p.ref);
  if (s === 'rwanda') props.Note = 'The census gives no names and no stated coordinate precision.';
  if (p.t === 'coffee processing site') props.Note = 'Tagged industrial=coffee: coffee is processed here. The tag does not say how.';
  if (p.t === 'named coffee plot') props.Note = 'A coffee plot someone named on OpenStreetMap. The name is the plot’s; it may or may not be a farm’s.';
  if (p.x) props['OpenStreetMap elements'] = `${String(p.x)} with this name within 1 km, shown as one point`;
  return {
    title: p.n ? String(p.n) : String(p.t).replace(/^./, (c) => c.toUpperCase()),
    subtitle: `${p.t === 'named coffee plot' ? 'Named coffee plot (OpenStreetMap)' : (KIND_LABEL[String(p.k)] ?? '')}${p.cc ? ` · ${String(p.cc)}` : ''}`,
    properties: props,
    citation: SOURCE_LABEL[s] ?? s,
    url: p.u ? String(p.u) : undefined,
  };
}

function plotSelection(p: Record<string, unknown>): SelectedFeature {
  if (p.s === 'hawaii') {
    return {
      title: `Coffee field, ${String(p.isl)}`,
      subtitle: 'Surveyed polygon · Hawaii Agricultural Land Use Baseline 2020',
      properties: { Area: `${p.ha} ha`, Island: String(p.isl), 'Object id': String(p.id) },
      citation:
        'Perroy, R. & Collier, E. (2021). 2020 Update to the Hawaiʻi Statewide Agricultural Land Use Baseline. Hawaii State Department of Agriculture. Public domain (State of Hawaii Terms of Use).',
      url: `${HAWAII_LAYER}/query?where=objectid%3D${String(p.id)}&outFields=*&f=html`,
    };
  }
  return {
    title: p.n ? String(p.n) : 'Coffee plot',
    subtitle: `OpenStreetMap ${String(p.id)}${p.cc ? ` · ${String(p.cc)}` : ''}`,
    properties: {
      Area: `${p.ha} ha`,
      Tag: String(p.tag),
      Country: String(p.cc || '—'),
      Note: 'A field someone traced. Not a farm: one farm can hold many plots.',
    },
    citation: '© OpenStreetMap contributors, ODbL 1.0',
    url: `https://www.openstreetmap.org/${String(p.id)}`,
  };
}

function countSelection(r: CountRow, meta: CountsFile['meta']): SelectedFeature {
  if (r[7] === 0) {
    return {
      title: r[5],
      subtitle: `Município, ${r[6]} · Brazil · IBGE Censo Agropecuário 2017`,
      properties: {
        'Coffee establishments (50+ trees), arabica + canephora': fmt(r[2]),
        Arabica: fmt(r[8] ?? 0),
        Canephora: fmt(r[9] ?? 0),
        'Hectares of coffee (area existing, both species)': r[3] === null ? 'withheld by IBGE (X)' : fmt(r[3]),
        Definition: meta.definitions.ibge,
        'IBGE code': r[4],
        Centroid: `GeoNames ${r[10]}`,
      },
      citation:
        'IBGE, Censo Agropecuário 2017, credited to IBGE. Reused with the source cited on the strength of an IBGE statement of 2009; IBGE’s own terms page could not be read. SIDRA table 6955. Centroid: GeoNames (CC BY 4.0).',
      url: SIDRA_CALL(r[4]),
      links: [{ label: `Centroid in GeoNames (${r[10]})`, url: `https://www.geonames.org/${r[10]}` }],
    };
  }
  return {
    title: r[5],
    subtitle: `District, ubigeo ${r[4]} · Peru · INEI IV CENAGRO 2012`,
    properties: {
      'Farm units with coffee': fmt(r[2]),
      'Hectares of coffee (planted)': fmt(Math.round(r[3] ?? 0)),
      Definition: meta.definitions.inei,
      Ubigeo: r[4],
      Centroid: `GeoNames ${r[10]}`,
    },
    citation:
      'INEI, IV Censo Nacional Agropecuario 2012, open microdata (Open Data Commons Attribution), counted per district. Centroid: GeoNames (CC BY 4.0).',
    url: INEI_PAGE,
    links: [{ label: `Centroid in GeoNames (${r[10]})`, url: `https://www.geonames.org/${r[10]}` }],
  };
}

function gridSelection(p: Record<string, unknown>, which: 'belt' | 'field'): SelectedFeature {
  const lon = Number(p.lon);
  const lat = Number(p.lat);
  if (which === 'belt') {
    return {
      title: `${fmt(Number(p.ha))} ha of coffee (modelled)`,
      subtitle: `0.1° cell at ${lat.toFixed(2)}°, ${lon.toFixed(2)}° · CROPGRIDS v1.08, about 2020`,
      properties: {
        'Harvested area': `${fmt(Number(p.ha))} ha`,
        Meaning:
          'CROPGRIDS spreads national and regional statistics over cropland: coffee is reported around here. It is not a mapped field.',
      },
      citation:
        'Tang, F.H.M., Nguyen, T.H., Conchedda, G. et al. CROPGRIDS: a global geo-referenced dataset of 173 crops. Sci Data 11, 413 (2024). CC BY 4.0.',
      url: 'https://doi.org/10.6084/m9.figshare.22491997',
    };
  }
  const osm = p.s === 'osm';
  return {
    title: `${fmt(Number(p.ha))} ha of mapped coffee`,
    subtitle: `0.01° cell at ${lat.toFixed(3)}°, ${lon.toFixed(3)}° · ${osm ? 'OpenStreetMap plots, Brazil' : 'SDPT patches, Honduras'}`,
    properties: {
      'Coffee inside the cell': `${fmt(Number(p.ha))} ha`,
      Method: 'Exact intersection of the dissolved polygons with the cell, areas in an equal-area projection.',
      ...(osm ? {} : { Map: 'The 2013 forest map of Honduras (ICF), in SDPT v1.0' }),
    },
    citation: osm
      ? '© OpenStreetMap contributors, ODbL 1.0'
      : 'Harris, N.L., Goldman, E.D. & Gibbes, S. (2019). Spatial Database of Planted Trees Version 1.0. World Resources Institute. CC BY 4.0.',
    url: osm
      ? `https://www.openstreetmap.org/#map=16/${lat.toFixed(4)}/${lon.toFixed(4)}`
      : 'https://www.wri.org/research/spatial-database-planted-trees-sdpt-version-10',
  };
}

// ── View ────────────────────────────────────────────────────────────────────────────────────────────────

const ramp = (stops: [number, string][]): ExpressionSpecification =>
  ['interpolate', ['linear'], ['get', 'ha'], ...stops.flat()] as unknown as ExpressionSpecification;

export default defineView({
  id: 'coffee-origins',
  category: 'coffee',
  order: 46,
  title: 'Coffee Origins: the Belt, the Fields and the Mills',
  shortTitle: 'Coffee Origins',
  badge: 'CROPGRIDS · OSM · IBGE',
  subtitle:
    'Where coffee grows, down to the field. A modelled band of 10.9 million harvested hectares circles the globe, 99 % of it between the tropics. Zoom in and it breaks into what open maps really hold: 60,254 coffee plots traced on OpenStreetMap (55,573 of them in one Brazilian state, Espírito Santo), Honduras’s 30,912 coffee patches, and 1,487 estates, mills, washing stations, processing sites and named plots in 50 countries, each linked to its record.',
  tags: ['coffee', 'farms', 'agriculture', 'cropgrids', 'openstreetmap', 'heatmap', 'grid', 'census'],
  source: {
    label:
      'CROPGRIDS v1.08 (Tang et al. 2024, CC BY 4.0) · © OpenStreetMap contributors (ODbL), via QLever · Spatial Database of Planted Trees v1.0 (Harris, Goldman & Gibbes 2019, WRI, CC BY 4.0) · State of Hawaii, Agricultural Land Use Baseline 2020 (Perroy & Collier 2021) · GeoNames (CC BY 4.0) · Macchiavello & Morjaria, Rwanda replication data (CC0) · Fuente: INEGI, DENUE · IBGE, Censo Agropecuário 2017 · INEI, IV CENAGRO 2012 (ODC-By) · Wikidata (CC0) · Fundación Circuito del Café and Esri Panamá',
    url: 'https://doi.org/10.6084/m9.figshare.22491997',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [10, 5], zoom: 1.6, pitch: 0 },
  },
  controls: [
    { id: 'belt', type: 'toggle', label: 'The belt: coffee hectares modelled from statistics (CROPGRIDS)', defaultValue: true },
    { id: 'fields', type: 'toggle', label: 'Mapped fields: grid and outlines (OpenStreetMap, SDPT, Hawaii)', defaultValue: true },
    { id: 'places', type: 'toggle', label: 'Places: estates, mills, washing stations, cooperatives', defaultValue: true },
    { id: 'counts', type: 'toggle', label: 'Farm counts: Brazil 2017 and Peru 2012', defaultValue: false },
    {
      id: 'placeKind',
      type: 'select',
      label: 'Places',
      options: [
        { value: 'all', label: 'All places (1,487)' },
        { value: 'farm', label: 'Farms, estates and named plots (529)' },
        { value: 'mill', label: 'Mills and washing stations (586)' },
        { value: 'processing', label: 'Coffee processing sites, OpenStreetMap (320)' },
        { value: 'coop', label: 'Cooperatives (52)' },
      ],
      defaultValue: 'all',
    },
    {
      id: 'countMetric',
      type: 'select',
      label: 'Count circles',
      options: [
        { value: 'count', label: 'Coffee establishments or farm units' },
        { value: 'ha', label: 'Hectares of coffee' },
      ],
      defaultValue: 'count',
    },
  ],
  legend: {
    title: 'Modelled (amber) against mapped (green)',
    stops: [
      {
        color: `linear-gradient(90deg, ${BELT.join(', ')})`,
        label:
          'The belt, modelled from statistics: CROPGRIDS harvested hectares per 0.1° cell, 25 to over 5,000 ha (about 2020). A glow at globe zoom, square cells from zoom 5',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'A lit belt cell means coffee is reported around there, not a mapped field: CROPGRIDS spreads national and regional statistics over cropland.',
      },
      {
        color: `linear-gradient(90deg, ${FIELD.join(', ')})`,
        label:
          'Mapped on the ground: hectares of traced coffee per 0.01° cell, from OpenStreetMap plots in Brazil and SDPT patches in Honduras (2013). Dots far out, cells from zoom 7',
      },
      {
        color: `linear-gradient(90deg, ${FIELD[2]} 0 60%, ${FIELD_LINE} 60%)`,
        label: 'Field outlines from zoom 9: OpenStreetMap plots outside Brazil, and Hawaii’s 2020 survey',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'An empty mapped layer says nothing about coffee being absent: it is empty wherever nobody traced fields. Minas Gerais, Brazil’s largest coffee state, has 14,803 ha traced in OpenStreetMap against more than a million hectares in the 2017 census.',
      },
      { color: KIND_COLOR.farm, label: 'Farm or estate (OpenStreetMap, GeoNames, Wikidata, Circuito del Café), and named coffee plots: plots someone named on OpenStreetMap, one point per name within 1 km' },
      { color: KIND_COLOR.mill, label: 'Mill or washing station (OpenStreetMap, INEGI DENUE, the Rwanda 2012 census)' },
      { color: KIND_COLOR.processing, label: 'Coffee processing site: OpenStreetMap industrial=coffee, most in southern Ethiopia, none named; and a few industrial sites with a coffee name' },
      { color: KIND_COLOR.coop, label: 'Cooperative or growers’ association (OpenStreetMap)' },
      {
        color: 'var(--fg-muted)',
        label:
          'A place is an estate, mill or station a source names or registers, or a coffee plot someone named on OpenStreetMap. A named plot is a field, not necessarily a farm; unnamed traced plots are never drawn as places.',
      },
      {
        color: `radial-gradient(circle, ${COUNT_COLOR}55 0 55%, ${COUNT_COLOR} 60% 70%, transparent 72%)`,
        label:
          'Farm counts, circle area = value. Brazil 2017 (IBGE): establishments with 50 or more coffee trees, counted per species, so a farm growing both counts twice. Peru 2012 (INEI): census farm units with coffee. IBGE, Censo Agropecuário 2017, credited to IBGE. Reused with the source cited on the strength of an IBGE statement of 2009; IBGE’s own terms page could not be read.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'The two counts differ in definition and year and are never added together. Under “Hectares of coffee” a município whose area IBGE withheld (X) gets no circle: 1,029 of Brazil’s 1,983.',
      },
    ],
  },
  bookmarks: [
    {
      label: 'Espírito Santo, Brazil',
      description:
        'The most thoroughly mapped coffee land in OpenStreetMap: 55,573 plots, 430,758 ha, inside the state’s OpenStreetMap boundary. Afonso Cláudio, near the middle, has more coffee establishments than any other Brazilian município: 2,986 (1,428 arabica, 1,558 canephora, IBGE 2017).',
      camera: { center: [-41.1, -20.1], zoom: 7.6, pitch: 0 },
      controls: { belt: true, fields: true, places: true, counts: true, placeKind: 'all', countMetric: 'count' },
    },
    {
      label: 'Di Linh, Vietnam’s Central Highlands',
      description:
        'The densest quarter-degree of the belt: 38,271 harvested hectares in the square 11.5–11.75°N, 108.0–108.25°E, about half its area. A modelled figure, spread from statistics.',
      camera: { center: [108.1, 11.6], zoom: 7.4, pitch: 0 },
      controls: { belt: true, fields: false, places: true, counts: false, placeKind: 'all', countMetric: 'count' },
    },
    {
      label: 'Sidama and Gedeo, Ethiopia',
      description:
        '263 coffee processing sites mapped between 5.7°N and 6.9°N, 269 in all of Ethiopia, none with a name. OpenStreetMap tags them industrial=coffee: coffee is processed there, the tag does not say how.',
      camera: { center: [38.4, 6.3], zoom: 8, pitch: 0 },
      controls: { belt: true, fields: false, places: true, counts: false, placeKind: 'processing', countMetric: 'count' },
    },
    {
      label: 'Lake Kivu, Rwanda',
      description:
        '213 washing stations from the 2012 census used by Macchiavello & Morjaria, 84 of them west of 29.5°E along the lake; 106 were cooperatives. The source gives no names.',
      camera: { center: [29.6, -2.1], zoom: 7.8, pitch: 0 },
      controls: { belt: true, fields: false, places: true, counts: false, placeKind: 'mill', countMetric: 'count' },
    },
    {
      label: 'Chikkamagaluru and Kodagu, India',
      description:
        '367 named coffee estates from GeoNames, 104 of them in the half-degree square 13.0–13.5°N, 75.5–76.0°E around Chikkamagaluru.',
      camera: { center: [75.7, 13.0], zoom: 8, pitch: 0 },
      controls: { belt: true, fields: false, places: true, counts: false, placeKind: 'farm', countMetric: 'count' },
    },
    {
      label: 'Western Honduras',
      description:
        'A whole country’s coffee as 30,912 patches from the 2013 forest map, median size 0.6 ha, 242,823 ha in all, drawn as a 0.01° grid.',
      camera: { center: [-88.9, 14.8], zoom: 8, pitch: 0 },
      controls: { belt: true, fields: true, places: true, counts: false, placeKind: 'all', countMetric: 'count' },
    },
  ],
  async mount(map: MapLibreMap, controls, onSelect, onStatus) {
    onStatus('Loading coffee origins…');
    const [belt, fields, plots, places, counts] = await Promise.all([
      fetchCachedJson<GridFile>(dataUrl('coffee-origins-belt.json')),
      fetchCachedJson<GridFile>(dataUrl('coffee-origins-fields.json')),
      fetchCachedJson<FeatureCollection>(dataUrl('coffee-origins-plots.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('coffee-origins-places.geojson')),
      fetchCachedJson<CountsFile>(dataUrl('coffee-origins-counts.json')),
    ]);
    const imagery = onDarkImagery(map);
    let state: ControlValues = { ...controls };

    map.addSource(SRC.beltPts, { type: 'geojson', data: gridFeatures(belt, false) });
    map.addSource(SRC.beltCells, { type: 'geojson', data: gridFeatures(belt, true) });
    map.addSource(SRC.fieldPts, { type: 'geojson', data: gridFeatures(fields, false) });
    map.addSource(SRC.fieldCells, { type: 'geojson', data: gridFeatures(fields, true) });
    map.addSource(SRC.plots, { type: 'geojson', data: plots });
    map.addSource(SRC.places, { type: 'geojson', data: places });
    map.addSource(SRC.counts, { type: 'geojson', data: countFeatures(counts, String(controls.countMetric)) });

    // 1. The belt: a heatmap at globe zoom that hands over to square cells around zoom 5.
    map.addLayer({
      id: L.beltHeat,
      type: 'heatmap',
      source: SRC.beltPts,
      maxzoom: 6,
      paint: {
        'heatmap-weight': ['interpolate', ['linear'], ['get', 'ha'], 25, 0.05, 1000, 0.5, 5000, 1],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 0.6, 5, 1.6],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 2.5, 3, 7, 5, 14],
        'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 4.3, imagery ? 0.9 : 0.8, 5.3, 0],
        'heatmap-color': [
          'interpolate',
          ['linear'],
          ['heatmap-density'],
          0, 'rgba(0,0,0,0)',
          0.15, 'rgba(124,45,18,0.55)',
          0.4, BELT[1],
          0.7, BELT[2],
          1, BELT[3],
        ],
      },
    });
    map.addLayer({
      id: L.beltCells,
      type: 'fill',
      source: SRC.beltCells,
      minzoom: 4.3,
      paint: {
        'fill-color': ramp([[25, BELT[0]], [300, BELT[1]], [1500, BELT[2]], [5000, BELT[3]]]),
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4.3, 0, 5.3, imagery ? 0.62 : 0.5, 9, imagery ? 0.4 : 0.3],
      },
    });

    // 2. Mapped fields as a 0.01° grid: dots far out, cells from zoom 7.
    map.addLayer({
      id: L.fieldDots,
      type: 'circle',
      source: SRC.fieldPts,
      maxzoom: 7.5,
      paint: {
        'circle-color': ramp([[1, FIELD[1]], [30, FIELD[2]], [80, FIELD[3]]]),
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1, 5, 1.6, 7.5, 3],
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 6.5, 0.9, 7.5, 0],
        'circle-stroke-width': imagery ? 0.4 : 0,
        'circle-stroke-color': '#022c22',
      },
    });
    map.addLayer({
      id: L.fieldCells,
      type: 'fill',
      source: SRC.fieldCells,
      minzoom: 6.5,
      paint: {
        'fill-color': ramp([[1, FIELD[0]], [20, FIELD[1]], [50, FIELD[2]], [100, FIELD[3]]]),
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6.5, 0, 7.5, imagery ? 0.85 : 0.75],
        'fill-outline-color': 'rgba(2,44,34,0.35)',
      },
    });

    // 3. Field outlines from zoom 9.
    map.addLayer({
      id: L.plotFill,
      type: 'fill',
      source: SRC.plots,
      minzoom: 9,
      paint: { 'fill-color': FIELD[2], 'fill-opacity': imagery ? 0.4 : 0.3 },
    });
    map.addLayer({
      id: L.plotLine,
      type: 'line',
      source: SRC.plots,
      minzoom: 9,
      paint: {
        'line-color': imagery ? FIELD[3] : FIELD_LINE,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 14, 2],
      },
    });

    // 5. Farm counts: circle area proportional to the value.
    const maxCount = Math.max(...counts.rows.map((r) => r[2]));
    const maxHa = Math.max(...counts.rows.map((r) => r[3] ?? 0));
    const radius = (max: number): ExpressionSpecification => [
      'interpolate',
      ['linear'],
      ['zoom'],
      2,
      ['*', 14, ['sqrt', ['/', ['get', 'v'], max]]],
      6,
      ['*', 30, ['sqrt', ['/', ['get', 'v'], max]]],
      10,
      ['*', 60, ['sqrt', ['/', ['get', 'v'], max]]],
    ];
    map.addLayer({
      id: L.counts,
      type: 'circle',
      source: SRC.counts,
      paint: {
        'circle-radius': radius(String(controls.countMetric) === 'ha' ? maxHa : maxCount),
        'circle-color': COUNT_COLOR,
        'circle-opacity': 0.22,
        'circle-stroke-color': COUNT_COLOR,
        'circle-stroke-width': 1,
        'circle-stroke-opacity': 0.9,
      },
    });

    // 4. Places, coloured by kind.
    map.addLayer({
      id: L.places,
      type: 'circle',
      source: SRC.places,
      paint: {
        'circle-color': ['match', ['get', 'k'], 'farm', KIND_COLOR.farm, 'mill', KIND_COLOR.mill, 'processing', KIND_COLOR.processing, KIND_COLOR.coop],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.6, 6, 3.4, 12, 6.5],
        'circle-stroke-color': imagery ? '#0b1020' : '#1e1b4b',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 1, 0.3, 8, 1.2],
        'circle-opacity': 0.95,
      },
    });
    map.addLayer({
      id: L.placeLabels,
      type: 'symbol',
      source: SRC.places,
      minzoom: 9.5,
      filter: ['has', 'n'],
      layout: {
        'text-field': ['get', 'n'],
        'text-size': 11,
        'text-offset': [0, 1.1],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: { 'text-color': '#fdf4ff', 'text-halo-color': '#0b1020', 'text-halo-width': 1.4 },
    });

    const visible = (ids: string[], on: boolean) => {
      for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    };

    const status = () => {
      const parts: string[] = [];
      if (state.belt) parts.push(`${fmt(belt.rows.length)} belt cells`);
      if (state.fields) parts.push(`${fmt(fields.rows.length)} mapped cells, ${fmt(plots.features.length)} outlines`);
      if (state.places) {
        const k = String(state.placeKind);
        const n = k === 'all' ? places.features.length : places.features.filter((f) => f.properties?.k === k).length;
        parts.push(`${fmt(n)} places`);
      }
      if (state.counts) {
        const n = countFeatures(counts, String(state.countMetric)).features.length; // the circles drawn
        parts.push(`${fmt(n)} count circles`);
      }
      onStatus(parts.length ? parts.join(' · ') : 'All layers off');
    };

    const apply = (next: ControlValues, first = false) => {
      visible(BELT_LAYERS, Boolean(next.belt));
      visible(FIELD_LAYERS, Boolean(next.fields));
      visible(PLACE_LAYERS, Boolean(next.places));
      visible(COUNT_LAYERS, Boolean(next.counts));
      const kind = String(next.placeKind ?? 'all');
      for (const id of PLACE_LAYERS) {
        if (!map.getLayer(id)) continue;
        const f = placeFilter(kind);
        const base: ExpressionSpecification | null = id === L.placeLabels ? ['has', 'n'] : null;
        map.setFilter(id, f && base ? ['all', base, f] : (f ?? base));
      }
      if (first || next.countMetric !== state.countMetric) {
        const metric = String(next.countMetric ?? 'count');
        (map.getSource(SRC.counts) as GeoJSONSource | undefined)?.setData(countFeatures(counts, metric));
        if (map.getLayer(L.counts)) map.setPaintProperty(L.counts, 'circle-radius', radius(metric === 'ha' ? maxHa : maxCount));
      }
      state = { ...next };
      status();
    };
    apply(controls, true);

    const clickable = [L.places, L.counts, L.plotFill, L.fieldCells, L.fieldDots, L.beltCells];
    const onClick = (e: MapMouseEvent) => {
      const pad = 5;
      const box: [PointLike, PointLike] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      for (const id of clickable) {
        if (!map.getLayer(id) || map.getLayoutProperty(id, 'visibility') === 'none') continue;
        const hit = map.queryRenderedFeatures(id === L.plotFill || id.endsWith('cells') ? e.point : box, { layers: [id] })[0];
        if (!hit) continue;
        const p = (hit.properties ?? {}) as Record<string, unknown>;
        if (id === L.places) onSelect(placeSelection(p));
        else if (id === L.counts) onSelect(countSelection(counts.rows[Number(p.i)], counts.meta));
        else if (id === L.plotFill) onSelect(plotSelection(p));
        else if (id === L.fieldCells || id === L.fieldDots) onSelect(gridSelection(p, 'field'));
        else onSelect(gridSelection(p, 'belt'));
        return;
      }
      onSelect(null);
    };
    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };
    map.on('click', onClick);
    for (const id of [L.places, L.counts, L.plotFill]) {
      map.on('mouseenter', id, onEnter);
      map.on('mouseleave', id, onLeave);
    }

    return {
      update(next) {
        apply(next);
      },
      cleanup() {
        map.off('click', onClick);
        for (const id of [L.places, L.counts, L.plotFill]) {
          map.off('mouseenter', id, onEnter);
          map.off('mouseleave', id, onLeave);
        }
        map.getCanvas().style.cursor = '';
        for (const id of [...ALL_LAYERS].reverse()) if (map.getLayer(id)) map.removeLayer(id);
        for (const id of Object.values(SRC)) if (map.getSource(id)) map.removeSource(id);
      },
    };
  },
});
