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
  { name: 'Dhaka', country: 'Bangladesh', coords: [90.4125, 23.8103], popM: 23.9, growthPct: 3.1, region: 'South Asia' },
  { name: 'São Paulo', country: 'Brazil', coords: [-46.6333, -23.5505], popM: 22.8, growthPct: 0.8, region: 'South America' },
  { name: 'Cairo', country: 'Egypt', coords: [31.2357, 30.0444], popM: 22.6, growthPct: 2.0, region: 'MENA' },
  { name: 'Mexico City', country: 'Mexico', coords: [-99.1332, 19.4326], popM: 22.5, growthPct: 0.9, region: 'North America' },
  { name: 'Beijing', country: 'China', coords: [116.4074, 39.9042], popM: 22.2, growthPct: 1.7, region: 'East Asia' },
  { name: 'Mumbai', country: 'India', coords: [72.8777, 19.076], popM: 21.7, growthPct: 1.6, region: 'South Asia' },
  { name: 'New York', country: 'USA', coords: [-74.006, 40.7128], popM: 19.6, growthPct: 0.3, region: 'North America' },
  { name: 'Kinshasa', country: 'DR Congo', coords: [15.2663, -4.4419], popM: 17.1, growthPct: 4.3, region: 'Africa' },
  { name: 'Lagos', country: 'Nigeria', coords: [3.3792, 6.5244], popM: 16.5, growthPct: 3.6, region: 'Africa' },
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
  { name: 'Nairobi', country: 'Kenya', coords: [36.8219, -1.2921], popM: 5.5, growthPct: 3.9, region: 'Africa' },
  { name: 'Sydney', country: 'Australia', coords: [151.2093, -33.8688], popM: 5.2, growthPct: 1.3, region: 'Oceania' },
  { name: 'San Francisco Bay', country: 'USA', coords: [-122.4194, 37.7749], popM: 4.6, growthPct: 0.4, region: 'North America' },
];

const GPW_SRC = 'nasa-gpw-src';
const GPW_LAYER = 'nasa-gpw-layer';
const SRC_ID = 'metros-src';
const DOT_ID = 'metros-dot';

export default defineView({
  id: 'population-density',
  category: 'society',
  order: 11,
  title: 'Global Population Density (NASA GPW v4)',
  shortTitle: 'Population Density',
  badge: 'NASA GPW',
  subtitle:
    'Gridded Population of the World raster tiles overlaid with top global megacities to show where humanity actually lives.',
  tags: ['population', 'demographics', 'urban', 'nasa', 'raster'],
  source: {
    label: 'NASA SEDAC GPW v4.11 (2020) + UN Urbanization',
    url: 'https://sedac.ciesin.columbia.edu/data/collection/gpw-v4',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [78, 24], zoom: 2.3, pitch: 8 },
  },
  controls: [
    {
      id: 'rasterOpacity',
      type: 'range',
      label: 'Population Grid Opacity',
      min: 0.1,
      max: 1.0,
      step: 0.05,
      defaultValue: 0.78,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      id: 'minPop',
      type: 'range',
      label: 'Megacity Markers',
      min: 4,
      max: 30,
      step: 1,
      defaultValue: 10,
      format: (v) => `${v}M+`,
    },
  ],
  legend: {
    title: 'Population Density (persons / km²)',
    gradient: 'linear-gradient(90deg, #fef9c3, #facc15, #f97316, #dc2626, #7f1d1d)',
    stops: [
      { color: '#fef9c3', label: 'Sparse (<5/km²)' },
      { color: '#f97316', label: 'Dense (250/km²)' },
      { color: '#7f1d1d', label: 'Megacity (1,000+/km²)' },
    ],
  },
  bookmarks: [
    {
      label: 'Indo-Gangetic Plain',
      description: 'One of the densest continuous human population belts on Earth',
      camera: { center: [82.5, 26.5], zoom: 4.8, pitch: 15 },
    },
    {
      label: 'Nile River Valley & Delta',
      description: 'Almost all of Egypt’s 110M residents clustered along a thin green ribbon',
      camera: { center: [31.2, 28.0], zoom: 5.8, pitch: 20 },
    },
    {
      label: 'Java & Southeast Asia',
      description: '150M+ people living on a single volcanic island',
      camera: { center: [110.2, -7.2], zoom: 6.0, pitch: 20 },
    },
    {
      label: 'Pearl River Delta & East China',
      description: 'Interconnected megacity corridor from Hong Kong to Shanghai',
      camera: { center: [117.0, 27.0], zoom: 4.5, pitch: 15 },
    },
  ],
  mount(map, controls, onSelect, onStatus) {
    map.addSource(GPW_SRC, {
      type: 'raster',
      tiles: [
        'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GPW_Population_Density_2020/default/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png',
      ],
      tileSize: 256,
      maxzoom: 7,
      attribution: 'NASA EOSDIS GIBS / SEDAC GPW v4',
    });

    map.addLayer({
      id: GPW_LAYER,
      type: 'raster',
      source: GPW_SRC,
      paint: {
        'raster-opacity': Number(controls.rasterOpacity ?? 0.78),
      },
    });

    const data: FeatureCollection = {
      type: 'FeatureCollection',
      features: METROS.map((m) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: m.coords },
        properties: { ...m },
      })),
    };

    map.addSource(SRC_ID, { type: 'geojson', data });
    const minPop = Number(controls.minPop ?? 10);

    map.addLayer({
      id: DOT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['>=', ['get', 'popM'], minPop],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'popM'], 4, 4, 20, 7.5, 37, 11],
        'circle-color': '#38bdf8',
        'circle-opacity': 0.85,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.5,
      },
    });

    onStatus('Streaming NASA GPW 2020 global population density tiles');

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
        if (map.getLayer(GPW_LAYER)) {
          map.setPaintProperty(GPW_LAYER, 'raster-opacity', Number(next.rasterOpacity ?? 0.78));
        }
        const filter: FilterSpecification = ['>=', ['get', 'popM'], Number(next.minPop ?? 10)];
        if (map.getLayer(DOT_ID)) map.setFilter(DOT_ID, filter);
      },
      cleanup() {
        map.off('click', DOT_ID, onClick);
        map.off('mouseenter', DOT_ID, onEnter);
        map.off('mouseleave', DOT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [DOT_ID, GPW_LAYER]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
        if (map.getSource(GPW_SRC)) map.removeSource(GPW_SRC);
      },
    };
  },
});
