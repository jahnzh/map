import type { FeatureCollection } from 'geojson';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'global-rail-src';
const LAYER_ID = 'global-rail-line';

export default defineView({
  id: 'global-railways',
  category: 'infrastructure',
  order: 5,
  title: 'Global Railways Network',
  shortTitle: 'Global Railways',
  badge: 'Natural Earth',
  subtitle:
    '25,000+ major passenger and freight rail corridors worldwide from Natural Earth 10m vector data.',
  tags: ['rail', 'trains', 'transport', 'infrastructure'],
  source: {
    label: 'Natural Earth 1:10m Railroads',
    url: 'https://www.naturalearthdata.com/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [15, 48], zoom: 3.1, pitch: 12 },
  },
  controls: [
    {
      id: 'maxRank',
      type: 'range',
      label: 'Network Detail (Scale Rank)',
      min: 4,
      max: 10,
      step: 1,
      defaultValue: 9,
      format: (v) => (v <= 5 ? 'Major trunks only' : v <= 7 ? 'Main corridors' : 'Full network'),
    },
  ],
  legend: {
    title: 'Rail Corridors',
    stops: [
      { color: '#34d399', label: 'Primary Trunk Lines' },
      { color: '#0ea5e9', label: 'Regional & Freight Lines' },
    ],
  },
  bookmarks: [
    {
      label: 'European Rail Web',
      description: 'Dense interconnected passenger rail across France, Germany, Italy & Alps',
      camera: { center: [9.0, 48.2], zoom: 4.8, pitch: 18 },
    },
    {
      label: 'Japan Rail & Shinkansen',
      description: 'High-density coastal rail backbone across Honshu & Kyushu',
      camera: { center: [137.5, 36.2], zoom: 5.5, pitch: 20 },
    },
    {
      label: 'Trans-Siberian Railway',
      description: '9,289 km continuous iron spine spanning Eurasia',
      camera: { center: [88.0, 56.0], zoom: 3.2, pitch: 12 },
    },
    {
      label: 'North American Freight Grid',
      description: 'Transcontinental corridors converging on Chicago & the Midwest',
      camera: { center: [-93.0, 40.5], zoom: 4.0, pitch: 12 },
    },
  ],
  async mount(map, controls, _onSelect, onStatus) {
    onStatus('Loading global 10m railway corridors…');
    const data = await fetchCachedJson<FeatureCollection>(dataUrl('railroads.geojson'));

    map.addSource(SRC_ID, { type: 'geojson', data });
    const maxRank = Number(controls.maxRank ?? 9);

    map.addLayer({
      id: LAYER_ID,
      type: 'line',
      source: SRC_ID,
      filter: ['<=', ['coalesce', ['get', 's'], 8], maxRank],
      paint: {
        'line-color': ['case', ['<=', ['coalesce', ['get', 's'], 8], 5], '#34d399', '#38bdf8'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 7, 1.8, 12, 2.8],
        'line-opacity': 0.78,
      },
    });

    onStatus(`${data.features.length.toLocaleString()} global railway segments loaded`);

    return {
      update(next) {
        if (map.getLayer(LAYER_ID)) {
          map.setFilter(LAYER_ID, ['<=', ['coalesce', ['get', 's'], 8], Number(next.maxRank ?? 9)]);
        }
      },
      cleanup() {
        if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
