import type { FeatureCollection } from 'geojson';
import type { ExpressionSpecification, FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'global-dams-src';
const GLOW_LAYER_ID = 'global-dams-glow';
const DOT_LAYER_ID = 'global-dams-dots';

const PURPOSE_COLOR_EXPR: ExpressionSpecification = [
  'match',
  ['get', 'purpose'],
  'Hydroelectricity', '#38bdf8',
  'Irrigation', '#22c55e',
  'Flood Control', '#f59e0b',
  'Water Supply', '#a855f7',
  'Multi-purpose', '#f43f5e',
  '#38bdf8',
];

function buildFilter(maxYear: number, purpose: string): FilterSpecification {
  const yearCond: FilterSpecification = ['<=', ['coalesce', ['get', 'year'], 1980], maxYear];
  if (purpose === 'all') return yearCond;
  return ['all', yearCond, ['==', ['get', 'purpose'], purpose]];
}

export default defineView({
  id: 'global-dams',
  category: 'infrastructure',
  order: 24,
  title: 'Global Major Dams & Reservoir Boom',
  shortTitle: 'Global Dams',
  badge: 'Dam Atlas',
  subtitle:
    'Scrub through more than a century of concrete mega-engineering — major dams worldwide colored by primary purpose and scaled by wall height, reservoir storage, and hydroelectric output.',
  tags: ['dams', 'hydro', 'water', 'infrastructure', 'reservoirs', 'rivers'],
  source: {
    label: 'Wikidata Global Dam Registry + WRI Global Power Plant Database',
    url: 'https://datasets.wri.org/dataset/globalpowerplantdatabase',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [24, 30], zoom: 2.0, pitch: 8 },
  },
  controls: [
    {
      id: 'maxYear',
      type: 'range',
      label: 'Built Through Year',
      min: 1900,
      max: 2026,
      step: 1,
      defaultValue: 2026,
      format: (v) => `≤ ${v}`,
    },
    {
      id: 'purpose',
      type: 'select',
      label: 'Primary Purpose',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Purposes' },
        { value: 'Hydroelectricity', label: 'Hydroelectricity' },
        { value: 'Irrigation', label: 'Irrigation' },
        { value: 'Flood Control', label: 'Flood Control' },
        { value: 'Water Supply', label: 'Water Supply' },
        { value: 'Multi-purpose', label: 'Multi-purpose' },
      ],
    },
  ],
  legend: {
    title: 'Primary Purpose',
    stops: [
      { color: '#38bdf8', label: 'Hydroelectricity' },
      { color: '#22c55e', label: 'Irrigation' },
      { color: '#f59e0b', label: 'Flood Control' },
      { color: '#a855f7', label: 'Water Supply' },
      { color: '#f43f5e', label: 'Multi-purpose' },
    ],
  },
  bookmarks: [
    {
      label: 'Three Gorges & Yangtze Cascade',
      description: 'Three Gorges, Baihetan, Xiluodu, Wudongde & Jinping-I mega-hydro staircase',
      camera: { center: [106.5, 29.2], zoom: 5.2, pitch: 18 },
    },
    {
      label: 'Itaipu & Paraná Basin',
      description: 'Binational hydroelectric titans along Brazil, Paraguay & Argentina’s Paraná corridor',
      camera: { center: [-53.5, -24.5], zoom: 5.2, pitch: 16 },
    },
    {
      label: 'Hoover Dam & Colorado River',
      description: 'Hoover, Glen Canyon, and western US multi-purpose desert water infrastructure',
      camera: { center: [-114.2, 36.6], zoom: 5.6, pitch: 20 },
    },
    {
      label: 'Grand Ethiopian Renaissance Dam & Nile',
      description: 'Africa’s largest hydroelectric dam on the Blue Nile alongside Aswan High Dam',
      camera: { center: [34.2, 17.5], zoom: 4.5, pitch: 14 },
    },
    {
      label: 'Norwegian Hydropower Heartland',
      description: 'High-head alpine reservoirs powering Europe’s green battery across southern Norway',
      camera: { center: [7.5, 60.2], zoom: 5.8, pitch: 20 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading global major dams & reservoir timeline…');
    const data = await fetchCachedJson<FeatureCollection>(dataUrl('global-dams.geojson'));

    map.addSource(SRC_ID, { type: 'geojson', data });

    const maxYear = Number(controls.maxYear ?? 2026);
    const purpose = String(controls.purpose ?? 'all');
    const filter = buildFilter(maxYear, purpose);

    map.addLayer({
      id: GLOW_LAYER_ID,
      type: 'circle',
      source: SRC_ID,
      filter,
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'scale'], 2],
          1, 5.5,
          4, 9.5,
          7, 15,
          10, 22,
        ],
        'circle-color': PURPOSE_COLOR_EXPR,
        'circle-opacity': 0.22,
        'circle-blur': 0.75,
      },
    });

    map.addLayer({
      id: DOT_LAYER_ID,
      type: 'circle',
      source: SRC_ID,
      filter,
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'scale'], 2],
          1, 2.3,
          4, 4.2,
          7, 7.0,
          10, 11.0,
        ],
        'circle-color': PURPOSE_COLOR_EXPR,
        'circle-opacity': 0.88,
        'circle-stroke-color': 'rgba(255,255,255,0.45)',
        'circle-stroke-width': 0.65,
      },
    });

    onStatus(`${data.features.length.toLocaleString()} global major dams loaded (scrub year 1900–2026)`);

    const handleClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const props: Record<string, string | number> = {
        Country: String(p.country ?? 'Unknown'),
        'Primary Purpose': String(p.purpose ?? 'Unknown'),
        'Completion Year': p.year ? String(p.year) : 'Unknown',
      };
      if (p.river) props['River'] = String(p.river);
      if (p.heightM) props['Dam Height'] = `${Number(p.heightM).toLocaleString()} m`;
      if (p.capacityMcm) props['Reservoir Capacity'] = `${Number(p.capacityMcm).toLocaleString()} million m³`;
      if (p.mw) props['Hydro Capacity'] = `${Number(p.mw).toLocaleString()} MW`;

      onSelect({
        title: String(p.name ?? 'Major Dam'),
        subtitle: `${p.purpose ?? 'Dam'} · ${p.country ?? ''}${p.year ? ` (${p.year})` : ''}`,
        properties: props,
        citation: 'Source: Wikidata Dam Registry & WRI Global Power Plant Database',
      });
    };

    const handleEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', DOT_LAYER_ID, handleClick);
    map.on('mouseenter', DOT_LAYER_ID, handleEnter);
    map.on('mouseleave', DOT_LAYER_ID, handleLeave);

    return {
      update(next) {
        const nextYear = Number(next.maxYear ?? 2026);
        const nextPurpose = String(next.purpose ?? 'all');
        const nextFilter = buildFilter(nextYear, nextPurpose);
        if (map.getLayer(GLOW_LAYER_ID)) map.setFilter(GLOW_LAYER_ID, nextFilter);
        if (map.getLayer(DOT_LAYER_ID)) map.setFilter(DOT_LAYER_ID, nextFilter);
      },
      cleanup() {
        map.off('click', DOT_LAYER_ID, handleClick);
        map.off('mouseenter', DOT_LAYER_ID, handleEnter);
        map.off('mouseleave', DOT_LAYER_ID, handleLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [DOT_LAYER_ID, GLOW_LAYER_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
