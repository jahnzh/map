import { defineView } from '../../lib/view-types';

export default defineView({
  id: 'urban-3d-buildings',
  category: 'infrastructure',
  order: 15,
  title: '3D Buildings, Places & Urban Form (OSM)',
  shortTitle: '3D Urban Explorer',
  badge: 'OpenFreeMap',
  subtitle:
    'Full Google-Maps–grade vector buildings, road grids, parks & 3D extrusions powered by OpenStreetMap / OpenFreeMap.',
  tags: ['buildings', '3d', 'osm', 'urban', 'cities'],
  source: {
    label: 'OpenFreeMap / OpenStreetMap Vector Tiles',
    url: 'https://openfreemap.org/',
  },
  stage: {
    basemap: 'osm-detail',
    projection: 'globe',
    terrain: false,
    camera: { center: [-73.985, 40.748], zoom: 15.2, pitch: 58, bearing: 28 },
  },
  controls: [],
  legend: {
    title: 'Street-Level Vector Geometry',
    stops: [
      { color: '#cbd5e1', label: '3D Extruded Building Footprints' },
      { color: '#86efac', label: 'Parks & Urban Green Space' },
      { color: '#93c5fd', label: 'Waterways & Harbors' },
    ],
  },
  bookmarks: [
    {
      label: 'Midtown Manhattan (3D Skyline)',
      description: 'Extruded skyscrapers along 5th Ave & Central Park',
      camera: { center: [-73.981, 40.754], zoom: 15.3, pitch: 60, bearing: 28 },
    },
    {
      label: 'Barcelona Eixample Superblocks',
      description: 'Iconic octagonal urban grid designed by Ildefons Cerdà',
      camera: { center: [2.164, 41.392], zoom: 15.4, pitch: 52, bearing: -45 },
    },
    {
      label: 'Tokyo Shibuya & Shinjuku',
      description: 'Ultra-dense Japanese rail stations and skyline clusters',
      camera: { center: [139.701, 35.659], zoom: 15.2, pitch: 58, bearing: -15 },
    },
    {
      label: 'Paris Eiffel Tower & Seine',
      description: 'Haussmann boulevards radiating outward from the Seine',
      camera: { center: [2.2945, 48.8584], zoom: 15.3, pitch: 58, bearing: 35 },
    },
  ],
  mount(_map, _controls, _onSelect, onStatus) {
    onStatus('Streaming OpenFreeMap full-resolution vector tiles + 3D buildings');
    return {
      cleanup() {
        // Pure basemap view
      },
    };
  },
});
