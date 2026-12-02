import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { defineView } from '../../lib/view-types';

interface Metro {
  name: string;
  country: string;
  coords: [number, number];
  popM: number;
  growthPct: number;
  region: string;
}

const METROS: Metro[] = [
  { name: 'Tokyo', country: 'Japan', coords: [139.6917, 35.6895], popM: 37.1, growthPct: -0.2, region: 'East Asia' },
  { name: 'Delhi', country: 'India', coords: [77.209, 28.6139], popM: 33.8, growthPct: 2.6, region: 'South Asia' },
  { name: 'Shanghai', country: 'China', coords: [121.4737, 31.2304], popM: 29.9, growthPct: 1.9, region: 'East Asia' },
  { name: 'São Paulo', country: 'Brazil', coords: [-46.6333, -23.5505], popM: 22.8, growthPct: 0.8, region: 'South America' },
  { name: 'Mexico City', country: 'Mexico', coords: [-99.1332, 19.4326], popM: 22.5, growthPct: 0.9, region: 'North America' },
  { name: 'Cairo', country: 'Egypt', coords: [31.2357, 30.0444], popM: 22.6, growthPct: 2.0, region: 'MENA' },
  { name: 'Dhaka', country: 'Bangladesh', coords: [90.4125, 23.8103], popM: 23.9, growthPct: 3.1, region: 'South Asia' },
  { name: 'Mumbai', country: 'India', coords: [72.8777, 19.076], popM: 21.7, growthPct: 1.6, region: 'South Asia' },
  { name: 'Beijing', country: 'China', coords: [116.4074, 39.9042], popM: 22.2, growthPct: 1.7, region: 'East Asia' },
  { name: 'New York', country: 'USA', coords: [-74.006, 40.7128], popM: 19.6, growthPct: 0.3, region: 'North America' },
  { name: 'Lagos', country: 'Nigeria', coords: [3.3792, 6.5244], popM: 16.5, growthPct: 3.6, region: 'Africa' },
  { name: 'Kinshasa', country: 'DR Congo', coords: [15.2663, -4.4419], popM: 17.1, growthPct: 4.3, region: 'Africa' },
  { name: 'Istanbul', country: 'Turkey', coords: [28.9784, 41.0082], popM: 16.0, growthPct: 1.3, region: 'Europe / MENA' },
  { name: 'Buenos Aires', country: 'Argentina', coords: [-58.3816, -34.6037], popM: 15.6, growthPct: 0.7, region: 'South America' },
  { name: 'Manila', country: 'Philippines', coords: [120.9842, 14.5995], popM: 14.9, growthPct: 1.8, region: 'SE Asia' },
  { name: 'Los Angeles', country: 'USA', coords: [-118.2437, 34.0522], popM: 12.6, growthPct: 0.2, region: 'North America' },
  { name: 'Jakarta', country: 'Indonesia', coords: [106.8456, -6.2088], popM: 11.4, growthPct: 1.4, region: 'SE Asia' },
  { name: 'Paris', country: 'France', coords: [2.3522, 48.8566], popM: 11.3, growthPct: 0.5, region: 'Europe' },
  { name: 'Bangkok', country: 'Thailand', coords: [100.5018, 13.7563], popM: 11.2, growthPct: 1.5, region: 'SE Asia' },
  { name: 'Seoul', country: 'South Korea', coords: [126.978, 37.5665], popM: 10.0, growthPct: 0.1, region: 'East Asia' },
  { name: 'London', country: 'UK', coords: [-0.1276, 51.5072], popM: 9.7, growthPct: 0.9, region: 'Europe' },
  { name: 'Singapore', country: 'Singapore', coords: [103.8198, 1.3521], popM: 6.1, growthPct: 1.1, region: 'SE Asia' },
  { name: 'San Francisco Bay', country: 'USA', coords: [-122.4194, 37.7749], popM: 4.6, growthPct: 0.4, region: 'North America' },
  { name: 'Sydney', country: 'Australia', coords: [151.2093, -33.8688], popM: 5.2, growthPct: 1.3, region: 'Oceania' },
  { name: 'Nairobi', country: 'Kenya', coords: [36.8219, -1.2921], popM: 5.5, growthPct: 3.9, region: 'Africa' },
  { name: 'Austin', country: 'USA', coords: [-97.7431, 30.2672], popM: 2.5, growthPct: 2.4, region: 'North America' },
  { name: 'Zurich & Swiss Alps', country: 'Switzerland', coords: [8.5417, 47.3769], popM: 1.4, growthPct: 0.9, region: 'Europe' },
];

const SRC_ID = 'metros-src';
const RING_ID = 'metros-ring';
const DOT_ID = 'metros-dot';
const LBL_ID = 'metros-lbl';

export default defineView({
  id: 'global-megacities',
  order: 3,
  title: 'Global Metros & Scale Explorer',
  shortTitle: 'Scale & Terrain',
  badge: 'z1 → z16',
  subtitle: 'Test smooth orbital-to-street resolution and 3D Terrain across major urban & mountain regions.',
  tags: ['urban', 'demographics', 'terrain'],
  source: {
    label: 'UN World Urbanization Prospects (Reference Sample)',
  },
  stage: {
    basemap: 'light-minimal',
    projection: 'globe',
    terrain: true,
    camera: { center: [12, 26], zoom: 2.0, pitch: 12 },
  },
  controls: [
    {
      id: 'minPop',
      type: 'range',
      label: 'Min Metro Population',
      min: 1,
      max: 25,
      step: 1,
      defaultValue: 1,
      format: (v) => `${v}M+`,
    },
  ],
  legend: {
    title: 'Annual Urban Growth Rate',
    gradient: 'linear-gradient(90deg, #3b82f6, #10b981, #f59e0b, #ef4444)',
    stops: [
      { color: '#3b82f6', label: 'Mature (<0.5%)' },
      { color: '#10b981', label: 'Steady (1.5%)' },
      { color: '#ef4444', label: 'Booming (3.5%+)' },
    ],
  },
  bookmarks: [
    {
      label: 'Swiss Alps (3D Terrain Showcase)',
      description: 'High-pitch view showing real 3D elevation over crisp vector cartography',
      camera: { center: [7.98, 46.58], zoom: 10.6, pitch: 65, bearing: 145 },
    },
    {
      label: 'San Francisco Bay (Zoom z11.5)',
      description: 'Crisp coastline, bridges & hills without noisy POI icons',
      camera: { center: [-122.42, 37.77], zoom: 11.5, pitch: 48, bearing: 20 },
    },
    {
      label: 'Tokyo Bay (Zoom z11)',
      description: 'World’s largest metro area rendered cleanly at regional scale',
      camera: { center: [139.75, 35.67], zoom: 11.0, pitch: 42, bearing: -15 },
    },
    {
      label: 'Manhattan Street Grid (Zoom z14.5)',
      description: 'Try toggling "Full Vector OSM" basemap here to compare detail levels',
      camera: { center: [-73.985, 40.748], zoom: 14.5, pitch: 52, bearing: 28 },
    },
  ],
  mount(map, controls, onSelect, onStatus) {
    const data: FeatureCollection = {
      type: 'FeatureCollection',
      features: METROS.map((m) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: m.coords },
        properties: { ...m },
      })),
    };

    map.addSource(SRC_ID, { type: 'geojson', data });
    const minPop = Number(controls.minPop ?? 1);

    map.addLayer({
      id: RING_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['>=', ['get', 'popM'], minPop],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'popM'], 1, 7, 15, 16, 37, 26],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['get', 'growthPct'],
          0, '#3b82f6',
          1.2, '#10b981',
          2.5, '#f59e0b',
          4.0, '#ef4444',
        ],
        'circle-opacity': 0.24,
      },
    });

    map.addLayer({
      id: DOT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['>=', ['get', 'popM'], minPop],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'popM'], 1, 4, 15, 8, 37, 13],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['get', 'growthPct'],
          0, '#3b82f6',
          1.2, '#10b981',
          2.5, '#f59e0b',
          4.0, '#ef4444',
        ],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.5,
      },
    });

    map.addLayer({
      id: LBL_ID,
      type: 'symbol',
      source: SRC_ID,
      filter: ['>=', ['get', 'popM'], minPop],
      layout: {
        'text-field': ['get', 'name'],
        'text-size': 11,
        'text-offset': [0, 1.2],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#1e293b',
        'text-halo-color': 'rgba(255,255,255,0.9)',
        'text-halo-width': 1.5,
      },
    });

    onStatus(`${METROS.length} metros loaded · Try the Swiss Alps bookmark with 3D Terrain on`);

    const onClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: `${p.name}, ${p.country}`,
        subtitle: String(p.region),
        properties: {
          'Metro Population': `${p.popM}M`,
          'Annual Growth': `${Number(p.growthPct) >= 0 ? '+' : ''}${p.growthPct}% / yr`,
        },
        citation: 'Source: UN World Urbanization Prospects',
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
        const min = Number(next.minPop ?? 1);
        const filter: FilterSpecification = ['>=', ['get', 'popM'], min];
        for (const id of [RING_ID, DOT_ID, LBL_ID]) {
          if (map.getLayer(id)) map.setFilter(id, filter);
        }
      },
      cleanup() {
        map.off('click', DOT_ID, onClick);
        map.off('mouseenter', DOT_ID, onEnter);
        map.off('mouseleave', DOT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [LBL_ID, DOT_ID, RING_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
