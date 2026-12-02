import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'power-plants-src';
const DOT_ID = 'power-plants-dots';

function buildFilter(fuel: string, minMw: number): FilterSpecification {
  const mwCond: FilterSpecification = ['>=', ['coalesce', ['get', 'mw'], 0], minMw];
  if (fuel === 'all') return mwCond;
  return ['all', mwCond, ['==', ['get', 'f'], fuel]];
}

export default defineView({
  id: 'power-plants',
  category: 'infrastructure',
  order: 3,
  title: 'Global Power Plants (34,900+ Facilities)',
  shortTitle: 'Power Plants',
  badge: 'WRI 35k',
  subtitle:
    'Every major power station on Earth from the World Resources Institute database, sized by MW capacity and colored by fuel.',
  tags: ['energy', 'power', 'solar', 'nuclear', 'wind', 'infrastructure'],
  source: {
    label: 'WRI Global Power Plant Database v1.3',
    url: 'https://datasets.wri.org/dataset/globalpowerplantdatabase',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [10, 34], zoom: 2.1, pitch: 8 },
  },
  controls: [
    {
      id: 'fuel',
      type: 'select',
      label: 'Primary Fuel Type',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Fuel Types' },
        { value: 'Solar', label: 'Solar' },
        { value: 'Wind', label: 'Wind' },
        { value: 'Hydro', label: 'Hydro' },
        { value: 'Nuclear', label: 'Nuclear' },
        { value: 'Gas', label: 'Natural Gas' },
        { value: 'Coal', label: 'Coal' },
        { value: 'Geothermal', label: 'Geothermal' },
      ],
    },
    {
      id: 'minMw',
      type: 'range',
      label: 'Minimum Capacity',
      min: 0,
      max: 1500,
      step: 50,
      defaultValue: 50,
      format: (v) => (v === 0 ? 'All (0+ MW)' : `${v.toLocaleString()}+ MW`),
    },
  ],
  legend: {
    title: 'Primary Fuel',
    stops: [
      { color: '#facc15', label: 'Solar' },
      { color: '#38bdf8', label: 'Wind' },
      { color: '#3b82f6', label: 'Hydro' },
      { color: '#22c55e', label: 'Nuclear' },
      { color: '#f97316', label: 'Gas' },
      { color: '#ef4444', label: 'Coal' },
      { color: '#a855f7', label: 'Geothermal / Other' },
    ],
  },
  bookmarks: [
    {
      label: 'European Renewables & Nuclear',
      description: 'French nuclear fleet alongside German & North Sea wind/solar',
      camera: { center: [8.0, 49.5], zoom: 4.5, pitch: 15 },
    },
    {
      label: 'China Mega-Hydro & Solar',
      description: 'Three Gorges Dam and massive western solar/wind corridors',
      camera: { center: [108.0, 32.5], zoom: 4.1, pitch: 12 },
    },
    {
      label: 'US Energy Belt',
      description: 'Texas wind/gas corridor, California solar & eastern nuclear',
      camera: { center: [-98.0, 37.5], zoom: 3.8, pitch: 12 },
    },
    {
      label: 'Iceland Geothermal',
      description: 'Volcanic geothermal & hydro clean grid across Iceland',
      camera: { center: [-19.0, 64.9], zoom: 6.0, pitch: 20 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading 34,936 global power plants…');
    const data = await fetchCachedJson<FeatureCollection>(dataUrl('power-plants.geojson'));

    map.addSource(SRC_ID, { type: 'geojson', data });

    const fuel = String(controls.fuel ?? 'all');
    const minMw = Number(controls.minMw ?? 50);

    map.addLayer({
      id: DOT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: buildFilter(fuel, minMw),
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'mw'], 1],
          0, 2,
          100, 3.5,
          1000, 7,
          5000, 14,
        ],
        'circle-color': [
          'match',
          ['get', 'f'],
          'Solar', '#facc15',
          'Wind', '#38bdf8',
          'Hydro', '#3b82f6',
          'Nuclear', '#22c55e',
          'Gas', '#f97316',
          'Coal', '#ef4444',
          'Oil', '#fb7185',
          'Geothermal', '#ec4899',
          '#a855f7',
        ],
        'circle-opacity': 0.8,
        'circle-stroke-color': 'rgba(255,255,255,0.35)',
        'circle-stroke-width': 0.5,
      },
    });

    onStatus(`${data.features.length.toLocaleString()} power plants loaded (GPU-filtered)`);

    const onClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const props: Record<string, string | number> = {
        'Primary Fuel': String(p.f ?? 'Unknown'),
        Capacity: `${Number(p.mw ?? 0).toLocaleString()} MW`,
        Country: String(p.c ?? ''),
      };
      if (p.o) props['Owner'] = String(p.o);
      if (p.y) props['Commissioned'] = String(p.y);
      onSelect({
        title: String(p.n ?? 'Power Plant'),
        subtitle: `${p.f} · ${Number(p.mw ?? 0).toLocaleString()} MW`,
        properties: props,
        citation: 'Source: WRI Global Power Plant Database',
      });
    };
    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', DOT_ID, onClick);
    map.on('mouseenter', DOT_ID, onEnter);
    map.on('mouseleave', DOT_ID, onLeave);

    return {
      update(next) {
        if (map.getLayer(DOT_ID)) {
          map.setFilter(DOT_ID, buildFilter(String(next.fuel ?? 'all'), Number(next.minMw ?? 50)));
        }
      },
      cleanup() {
        map.off('click', DOT_ID, onClick);
        map.off('mouseenter', DOT_ID, onEnter);
        map.off('mouseleave', DOT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        if (map.getLayer(DOT_ID)) map.removeLayer(DOT_ID);
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
