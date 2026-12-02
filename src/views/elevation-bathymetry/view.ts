import { TERRAIN_SOURCE_ID } from '../../lib/basemaps';
import { defineView } from '../../lib/view-types';

export default defineView({
  id: 'elevation-bathymetry',
  category: 'earth',
  order: 10,
  title: 'Elevation, Bathymetry & 3D Relief',
  shortTitle: 'Elevation & Ocean',
  badge: '3D DEM',
  subtitle:
    'Global seafloor bathymetry (GEBCO / Esri) combined with live 3D AWS Terrarium elevation terrain.',
  tags: ['elevation', 'bathymetry', 'mountains', 'ocean', 'terrain', '3d'],
  source: {
    label: 'GEBCO / Esri World Ocean Base + AWS Terrarium DEM',
    url: 'https://www.gebco.net/',
  },
  stage: {
    basemap: 'ocean-bathymetry',
    projection: 'globe',
    terrain: true,
    camera: { center: [86.9, 27.98], zoom: 8.6, pitch: 65, bearing: 15 },
  },
  controls: [
    {
      id: 'exaggeration',
      type: 'range',
      label: '3D Terrain Exaggeration',
      min: 0.5,
      max: 4.0,
      step: 0.25,
      defaultValue: 1.75,
      format: (v) => `${v.toFixed(2)}×`,
    },
  ],
  legend: {
    title: 'Bathymetry & Topography',
    gradient: 'linear-gradient(90deg, #0c4a6e, #38bdf8, #e2e8f0, #a8a29e, #78716c)',
    stops: [
      { color: '#0c4a6e', label: 'Deep Trenches (-10 km)' },
      { color: '#38bdf8', label: 'Continental Shelf' },
      { color: '#78716c', label: 'Mountain Ranges (+8 km)' },
    ],
  },
  bookmarks: [
    {
      label: 'Mount Everest & Himalayas (3D)',
      description: 'The Tibetan Plateau colliding with the Indian subcontinent',
      camera: { center: [86.92, 27.98], zoom: 9.2, pitch: 66, bearing: 15 },
    },
    {
      label: 'Swiss Alps & Jungfrau (3D)',
      description: 'Glacial valleys and alpine peaks rendered in 3D relief',
      camera: { center: [7.98, 46.58], zoom: 10.6, pitch: 65, bearing: 145 },
    },
    {
      label: 'Grand Canyon, Arizona (3D)',
      description: 'Carved Colorado River gorge visible directly in DEM elevation',
      camera: { center: [-112.14, 36.1], zoom: 10.8, pitch: 64, bearing: -30 },
    },
    {
      label: 'Mariana Trench & Pacific Floor',
      description: 'Deepest oceanic trench on Earth (-10,984 m Challenger Deep)',
      camera: { center: [144.0, 17.5], zoom: 4.5, pitch: 18 },
    },
    {
      label: 'Mid-Atlantic Ridge',
      description: 'Submerged volcanic mountain chain running down the Atlantic Ocean',
      camera: { center: [-32.0, 28.0], zoom: 3.1, pitch: 15 },
    },
  ],
  mount(map, controls, _onSelect, onStatus) {
    const applyExag = (exag: number) => {
      if (map.getSource(TERRAIN_SOURCE_ID)) {
        try {
          map.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: exag });
        } catch {
          // ignore
        }
      }
      onStatus(`3D DEM relief active (${exag.toFixed(2)}× vertical exaggeration) · Right-drag to tilt`);
    };

    applyExag(Number(controls.exaggeration ?? 1.75));

    return {
      update(next) {
        applyExag(Number(next.exaggeration ?? 1.75));
      },
      cleanup() {
        // Terrain lifecycle handled by GlobeStage
      },
    };
  },
});
