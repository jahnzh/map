import type { FeatureCollection } from 'geojson';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'specialty-coffee-src';
const HEAT_SRC_ID = 'specialty-coffee-heat-src';
const HEAT_ID = 'specialty-coffee-heat';
const CLUSTER_ID = 'specialty-coffee-clusters';
const CLUSTER_COUNT_ID = 'specialty-coffee-cluster-count';
const POINT_ID = 'specialty-coffee-points';
const LABEL_ID = 'specialty-coffee-labels';

function filterFeatures(raw: FeatureCollection, kindFilter: string): FeatureCollection {
  if (kindFilter === 'all') return raw;
  return {
    type: 'FeatureCollection',
    features: raw.features.filter((f) => {
      const k = f.properties?.k;
      if (kindFilter === 'roasters') return k === 'Coffee Roaster' || k === 'Roaster & Cafe';
      if (kindFilter === 'pourover') return f.properties?.po === 1;
      return k === kindFilter;
    }),
  };
}

export default defineView({
  id: 'specialty-coffee',
  category: 'coffee',
  order: 1,
  title: 'Global Specialty Coffee Shops & Micro-Roasters',
  shortTitle: 'Specialty Coffee',
  badge: 'OSM Global',
  subtitle:
    'Worldwide third-wave specialty cafes, pour-over bars, and micro-roasters extracted from OpenStreetMap.',
  tags: ['coffee', 'roasters', 'specialty', 'osm', 'culture'],
  source: {
    label: 'OpenStreetMap Contributors (Overpass Specialty & Roaster Tags)',
    url: 'https://www.openstreetmap.org/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [12, 32], zoom: 2.0, pitch: 8 },
  },
  controls: [
    {
      id: 'kind',
      type: 'select',
      label: 'Shop Category',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Specialty & Roasters' },
        { value: 'roasters', label: 'Roasters & Roaster-Cafes Only' },
        { value: 'Specialty Cafe', label: 'Specialty Cafes' },
        { value: 'pourover', label: 'Tagged Pour-Over Bars' },
      ],
    },
    {
      id: 'heatmap',
      type: 'toggle',
      label: 'Global Coffee Culture Heatmap',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Venue Type',
    stops: [
      { color: '#f59e0b', label: 'Coffee Roaster' },
      { color: '#fb7185', label: 'Roaster & Cafe' },
      { color: '#38bdf8', label: 'Specialty Cafe' },
    ],
  },
  bookmarks: [
    {
      label: 'Tokyo Specialty Coffee Scene',
      description: 'Shibuya, Kiyosumi-Shirakawa & Omotesando micro-roasters',
      camera: { center: [139.73, 35.675], zoom: 11.8, pitch: 35 },
    },
    {
      label: 'Melbourne Coffee Capitals',
      description: 'Fitzroy, Collingwood & CBD specialty roasters',
      camera: { center: [144.975, -37.805], zoom: 12.2, pitch: 35 },
    },
    {
      label: 'Oslo & Nordic Light Roasts',
      description: 'Grünerløkka and downtown Nordic specialty roasteries',
      camera: { center: [10.755, 59.918], zoom: 12.5, pitch: 35 },
    },
    {
      label: 'San Francisco & Bay Area',
      description: 'Mission, SoMa, Oakland & Berkeley third-wave hubs',
      camera: { center: [-122.41, 37.775], zoom: 11.6, pitch: 35 },
    },
    {
      label: 'London East & Soho',
      description: 'Shoreditch, Hackney & Soho independent roasteries',
      camera: { center: [-0.09, 51.52], zoom: 11.8, pitch: 35 },
    },
    {
      label: 'Seoul Seongsu & Gangnam',
      description: 'High-density specialty cafes and roasteries across Seoul',
      camera: { center: [127.02, 37.54], zoom: 11.5, pitch: 35 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading global specialty coffee shops & micro-roasters…');
    const raw = await fetchCachedJson<FeatureCollection>(dataUrl('specialty-coffee.geojson'));
    const kind = String(controls.kind ?? 'all');
    const showHeat = Boolean(controls.heatmap);
    const filtered = filterFeatures(raw, kind);

    map.addSource(SRC_ID, {
      type: 'geojson',
      data: filtered,
      cluster: true,
      clusterMaxZoom: 11,
      clusterRadius: 42,
    });

    map.addSource(HEAT_SRC_ID, {
      type: 'geojson',
      data: filtered,
    });

    map.addLayer({
      id: HEAT_ID,
      type: 'heatmap',
      source: HEAT_SRC_ID,
      layout: { visibility: showHeat ? 'visible' : 'none' },
      paint: {
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 1, 0.9, 10, 2.5],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 1, 16, 10, 26],
        'heatmap-opacity': 0.8,
        'heatmap-color': [
          'interpolate',
          ['linear'],
          ['heatmap-density'],
          0, 'rgba(0,0,0,0)',
          0.2, '#78350f',
          0.45, '#d97706',
          0.7, '#fb923c',
          1, '#fef08a',
        ],
      },
    });

    map.addLayer({
      id: CLUSTER_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': [
          'step',
          ['get', 'point_count'],
          '#d97706',
          20, '#f59e0b',
          100, '#fb7185',
          400, '#f43f5e',
        ],
        'circle-radius': ['step', ['get', 'point_count'], 13, 20, 17, 100, 22, 400, 28],
        'circle-opacity': 0.88,
        'circle-stroke-color': 'rgba(255,255,255,0.65)',
        'circle-stroke-width': 1.5,
      },
    });

    map.addLayer({
      id: CLUSTER_COUNT_ID,
      type: 'symbol',
      source: SRC_ID,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 11,
      },
      paint: {
        'text-color': '#ffffff',
      },
    });

    map.addLayer({
      id: POINT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 4, 12, 6.5, 16, 9],
        'circle-color': [
          'match',
          ['get', 'k'],
          'Coffee Roaster', '#f59e0b',
          'Roaster & Cafe', '#fb7185',
          '#38bdf8',
        ],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.4,
      },
    });

    map.addLayer({
      id: LABEL_ID,
      type: 'symbol',
      source: SRC_ID,
      minzoom: 12.5,
      filter: ['!', ['has', 'point_count']],
      layout: {
        'text-field': ['get', 'n'],
        'text-size': 11,
        'text-offset': [0, 1.2],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#fef3c7',
        'text-halo-color': '#090d16',
        'text-halo-width': 1.4,
      },
    });

    onStatus(`${filtered.features.length.toLocaleString()} specialty shops & roasters mapped globally`);

    const onClusterClick = async (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f || f.geometry.type !== 'Point') return;
      const clusterId = f.properties?.cluster_id;
      const src = map.getSource(SRC_ID) as GeoJSONSource;
      try {
        const zoom = await src.getClusterExpansionZoom(clusterId);
        map.easeTo({
          center: f.geometry.coordinates as [number, number],
          zoom: Math.min(zoom + 0.5, 15),
          duration: 700,
        });
      } catch {
        // ignore
      }
    };

    const onPointClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const props: Record<string, string | number> = {
        Type: String(p.k ?? 'Specialty Cafe'),
      };
      if (p.ci) props['City'] = String(p.ci);
      if (p.co) props['Country'] = String(p.co);
      if (p.rb) props['Roaster Served'] = String(p.rb);
      if (Number(p.po) === 1) props['Brew Methods'] = 'Pour-Over tagged';
      onSelect({
        title: String(p.n ?? 'Specialty Coffee Shop'),
        subtitle: p.ci ? `${p.ci}${p.co ? `, ${p.co}` : ''}` : String(p.k ?? ''),
        properties: props,
        citation: 'Source: OpenStreetMap Overpass',
        url: typeof p.w === 'string' && p.w ? p.w : undefined,
      });
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', CLUSTER_ID, onClusterClick);
    map.on('click', POINT_ID, onPointClick);
    map.on('mouseenter', CLUSTER_ID, onEnter);
    map.on('mouseleave', CLUSTER_ID, onLeave);
    map.on('mouseenter', POINT_ID, onEnter);
    map.on('mouseleave', POINT_ID, onLeave);

    return {
      update(next) {
        const nextKind = String(next.kind ?? 'all');
        const nextHeat = Boolean(next.heatmap);
        const nextData = filterFeatures(raw, nextKind);
        (map.getSource(SRC_ID) as GeoJSONSource | undefined)?.setData(nextData);
        (map.getSource(HEAT_SRC_ID) as GeoJSONSource | undefined)?.setData(nextData);
        if (map.getLayer(HEAT_ID)) {
          map.setLayoutProperty(HEAT_ID, 'visibility', nextHeat ? 'visible' : 'none');
        }
        onStatus(`${nextData.features.length.toLocaleString()} specialty shops & roasters shown`);
      },
      cleanup() {
        map.off('click', CLUSTER_ID, onClusterClick);
        map.off('click', POINT_ID, onPointClick);
        map.off('mouseenter', CLUSTER_ID, onEnter);
        map.off('mouseleave', CLUSTER_ID, onLeave);
        map.off('mouseenter', POINT_ID, onEnter);
        map.off('mouseleave', POINT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [LABEL_ID, POINT_ID, CLUSTER_COUNT_ID, CLUSTER_ID, HEAT_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
        if (map.getSource(HEAT_SRC_ID)) map.removeSource(HEAT_SRC_ID);
      },
    };
  },
});
