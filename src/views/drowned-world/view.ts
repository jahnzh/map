import type { MapMouseEvent } from 'maplibre-gl';
import { defineView } from '../../lib/view-types';
import { hideBasemap } from './basemap';
import { indexAt, maximum, minimum, width } from './model';
import { relief } from './data';
import { layerId, terrainLayer } from './layer';
import { Panel, metres } from './Panel';

const source = 'https://www.gebco.net/data-products-gridded-bathymetry-data/gebco2026-grid';

export default defineView({
  id: 'drowned-world',
  order: 49,
  category: 'earth',
  title: 'The Drowned World',
  shortTitle: 'Drowned World',
  badge: 'GEBCO 2026',
  subtitle: 'Move the sea across modern relief and ice. An illustration only. No flood forecast or historical reconstruction.',
  tags: ['sea level', 'bathymetry', 'terrain', 'Doggerland', 'Beringia', 'Sunda Shelf'],
  source: { label: 'GEBCO Bathymetric Compilation Group 2026 · Ice surface grid', url: source },
  stage: {
    basemap: 'dark-nolabels', projection: 'globe', essentialFlights: false,
    camera: { center: [91, 19], zoom: 1.75 },
  },
  controls: [
    { id: 'level', type: 'range', label: 'Sea level', min: minimum, max: maximum, step: 1, defaultValue: 0 },
    { id: 'coast', type: 'toggle', label: 'Present coast', defaultValue: true },
    { id: 'relief', type: 'range', label: 'Relief shading', min: 0, max: 2, step: 0.1, defaultValue: 1 },
  ],
  ControlPanel: Panel,
  legend: {
    title: 'Height relative to slider',
    gradient: 'linear-gradient(90deg,#050e33,#094d82,#38c7c9 49%,#f5d18a 50%,#599463,#96634d,#fcf7de)',
    stops: [
      { color: '#050e33', label: 'Deep water · −6,500 m or lower' },
      { color: '#38c7c9', label: 'Shallows · just below' },
      { color: '#f5d18a', label: 'Low shores · just above' },
      { color: '#fcf7de', label: 'Heights · +5,500 m or higher' },
      { color: '#ff617a', label: 'Present 0 m contour · includes basins' },
    ],
  },
  bookmarks: [
    { label: 'Doggerland', description: 'Look between Britain and the Netherlands at −120 m.', camera: { center: [3, 54], zoom: 4.5 }, controls: { level: -120, coast: true } },
    { label: 'Beringia', description: 'Follow exposed land across the date line at −120 m.', camera: { center: [-171, 65], zoom: 3.6 }, controls: { level: -120, coast: true } },
    { label: 'Sunda Shelf', description: 'Trace the low ground linking Borneo and Sumatra at −120 m.', camera: { center: [107, 1], zoom: 3.9 }, controls: { level: -120, coast: true } },
    { label: 'Mid-Atlantic Ridge', description: 'Lower the surface to −4,000 m to reveal a spine of peaks.', camera: { center: [-44, 26], zoom: 2.6 }, controls: { level: -4000, coast: false } },
  ],
  async mount(map, controls, onSelect, onStatus) {
    const style = map.style;
    const base = map.getStyle().layers;
    onStatus('Loading global relief…');
    const { grid } = await relief();
    if (map.style !== style) return { cleanup() {} };
    const state = { level: +controls.level, relief: +controls.relief, coast: !!controls.coast };
    map.addLayer(terrainLayer(grid, state));
    const restoreBasemap = hideBasemap(map, base);
    onStatus('');
    const inspect = ({ lngLat, point }: MapMouseEvent) => {
      if (map.project(lngLat).dist(point) > 3) return;
      const i = indexAt(lngLat.lng, lngLat.lat);
      const elevation = grid[i];
      const lat = (Math.floor(i / width) + .5125) / 6 - 90;
      const lng = (i % width + .5125) / 6 - 180;
      onSelect({
        title: `GEBCO sample · ${metres(elevation)}`,
        subtitle: `${lat.toFixed(4)}°, ${lng.toFixed(4)}° · latitude, longitude`,
        properties: {
          'Level when picked': metres(state.level),
          'Surface then': elevation <= state.level ? 'Water' : 'Land',
          'Relative height': metres(elevation - state.level),
          'Native grid': '15″ · ice surface',
        },
        citation: 'GEBCO Bathymetric Compilation Group 2026 (2026). The GEBCO_2026 Grid. Assumed mean sea level, with local shallow-water datum differences. Unsuitable for navigation.',
        url: source,
        links: [{ label: 'GEBCO terms and disclaimer', url: 'https://www.gebco.net/data-products/gridded-bathymetry/terms-of-use' }],
      });
    };
    map.on('click', inspect);
    return {
      update(next) {
        state.level = +next.level;
        state.relief = +next.relief;
        state.coast = !!next.coast;
        map.triggerRepaint();
      },
      cleanup() {
        map.off('click', inspect);
        restoreBasemap();
        if (map.getLayer(layerId)) map.removeLayer(layerId);
      },
    };
  },
});
