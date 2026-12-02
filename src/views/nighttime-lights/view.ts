import { defineView } from '../../lib/view-types';

const SRC_ID = 'nasa-black-marble-src';
const LAYER_ID = 'nasa-black-marble-layer';

export default defineView({
  id: 'nighttime-lights',
  category: 'earth',
  order: 8,
  title: 'Earth at Night (NASA Black Marble)',
  shortTitle: 'Nighttime Lights',
  badge: 'NASA GIBS',
  subtitle:
    'VIIRS satellite night-light imagery showing global urbanization, highway ribbons, fishing fleets, and dark skies.',
  tags: ['night', 'lights', 'urban', 'satellite', 'nasa'],
  source: {
    label: 'NASA EOSDIS GIBS — VIIRS Black Marble',
    url: 'https://blackmarble.gsfc.nasa.gov/',
  },
  stage: {
    basemap: 'dark-nolabels',
    projection: 'globe',
    terrain: false,
    camera: { center: [15, 34], zoom: 2.2, pitch: 10 },
  },
  controls: [
    {
      id: 'opacity',
      type: 'range',
      label: 'Night Lights Opacity',
      min: 0.2,
      max: 1.0,
      step: 0.05,
      defaultValue: 0.95,
      format: (v) => `${Math.round(v * 100)}%`,
    },
  ],
  legend: {
    title: 'Artificial Radiance',
    gradient: 'linear-gradient(90deg, #050811, #1e3a5f, #f59e0b, #fef9c3)',
    stops: [
      { color: '#0f172a', label: 'Dark Sky / Unlit' },
      { color: '#f59e0b', label: 'Towns & Corridors' },
      { color: '#fef9c3', label: 'Megacity Cores' },
    ],
  },
  bookmarks: [
    {
      label: 'Korean Peninsula (DMZ Contrast)',
      description: 'One of the sharpest geopolitical borders visible from space',
      camera: { center: [127.5, 38.0], zoom: 5.5, pitch: 18 },
    },
    {
      label: 'Nile River & Delta at Night',
      description: 'A golden ribbon of civilization winding through the dark Sahara',
      camera: { center: [31.3, 28.5], zoom: 5.6, pitch: 20 },
    },
    {
      label: 'Western Europe & Po Valley',
      description: 'Dense urban glow across Benelux, London, Paris and Northern Italy',
      camera: { center: [7.5, 47.5], zoom: 4.5, pitch: 15 },
    },
    {
      label: 'US Eastern Seaboard & Interstate Grid',
      description: 'BosWash corridor and the sharp 100th Meridian agricultural divide',
      camera: { center: [-86.0, 38.0], zoom: 4.0, pitch: 15 },
    },
  ],
  mount(map, controls, _onSelect, onStatus) {
    map.addSource(SRC_ID, {
      type: 'raster',
      tiles: [
        'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png',
      ],
      tileSize: 256,
      maxzoom: 8,
      attribution: 'NASA EOSDIS GIBS VIIRS Black Marble',
    });

    map.addLayer({
      id: LAYER_ID,
      type: 'raster',
      source: SRC_ID,
      paint: {
        'raster-opacity': Number(controls.opacity ?? 0.95),
        'raster-contrast': 0.15,
      },
    });

    onStatus('Streaming NASA VIIRS Black Marble nighttime tiles (z0–z8)');

    return {
      update(next) {
        if (map.getLayer(LAYER_ID)) {
          map.setPaintProperty(LAYER_ID, 'raster-opacity', Number(next.opacity ?? 0.95));
        }
      },
      cleanup() {
        if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
