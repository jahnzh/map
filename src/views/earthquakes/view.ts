import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const FEED_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson';
const SOURCE_ID = 'usgs-quakes-src';
const PLATES_SRC_ID = 'tectonic-plates-src';
const PLATES_LAYER_ID = 'tectonic-plates-line';
const HEAT_LAYER_ID = 'usgs-quakes-heat';
const GLOW_LAYER_ID = 'usgs-quakes-glow';
const POINT_LAYER_ID = 'usgs-quakes-pts';

let cachedFeed: FeatureCollection | null = null;

async function fetchEarthquakes(): Promise<FeatureCollection> {
  if (cachedFeed) return cachedFeed;
  const res = await fetch(FEED_URL);
  if (!res.ok) throw new Error(`USGS HTTP ${res.status}`);
  const raw = (await res.json()) as FeatureCollection;
  for (const f of raw.features) {
    if (f.geometry.type === 'Point') {
      const depthKm = typeof f.geometry.coordinates[2] === 'number' ? f.geometry.coordinates[2] : 10;
      f.properties = {
        ...f.properties,
        depthKm: Math.round(depthKm * 10) / 10,
      };
    }
  }
  cachedFeed = raw;
  return raw;
}

export default defineView({
  id: 'earthquakes',
  category: 'earth',
  order: 6,
  title: 'Live Earthquakes & Tectonic Plates',
  shortTitle: 'Earthquakes & Plates',
  badge: 'Live USGS',
  subtitle:
    'Real-time M2.5+ seismic events streamed from USGS overlaid on PB2002 tectonic plate boundaries.',
  tags: ['live', 'earth', 'geology', 'tectonics', 'earthquakes'],
  source: {
    label: 'USGS Earthquake Hazards + PB2002 Plate Boundaries',
    url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [145, 22], zoom: 2.1, pitch: 10 },
  },
  controls: [
    {
      id: 'minMag',
      type: 'range',
      label: 'Minimum Magnitude',
      min: 2.5,
      max: 6.5,
      step: 0.1,
      defaultValue: 3.5,
      format: (v) => `M ${v.toFixed(1)}+`,
    },
    {
      id: 'showPlates',
      type: 'toggle',
      label: 'Tectonic Plate Boundaries',
      defaultValue: true,
    },
    {
      id: 'heatmap',
      type: 'toggle',
      label: 'Density Heatmap Layer',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Focal Depth & Plate Ridges',
    gradient: 'linear-gradient(90deg, #f97316, #f43f5e, #a855f7, #38bdf8)',
    stops: [
      { color: '#f97316', label: 'Shallow (0–25 km)' },
      { color: '#a855f7', label: 'Mid (100 km)' },
      { color: '#38bdf8', label: 'Deep (300+ km)' },
      { color: '#fbbf24', label: 'Plate Boundary' },
    ],
  },
  bookmarks: [
    {
      label: 'Japan & Kuril Trench',
      description: 'Active Pacific subduction zone with frequent shallow & deep quakes',
      camera: { center: [141.5, 37.5], zoom: 5.2, pitch: 28 },
    },
    {
      label: 'California & San Andreas',
      description: 'Transform boundary along the Pacific & North American plates',
      camera: { center: [-119.5, 36.2], zoom: 5.8, pitch: 25 },
    },
    {
      label: 'Mid-Atlantic Ridge & Iceland',
      description: 'Divergent oceanic plate boundary splitting Iceland in two',
      camera: { center: [-20.0, 62.0], zoom: 4.5, pitch: 18 },
    },
    {
      label: 'Indonesia & Ring of Fire',
      description: 'Complex multi-plate collision corridor',
      camera: { center: [122.0, -4.0], zoom: 4.4, pitch: 15 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Fetching live USGS seismic feed + PB2002 tectonic plates…');

    const [plates, quakes] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('tectonic-plates.geojson')).catch(
        (): FeatureCollection => ({ type: 'FeatureCollection', features: [] })
      ),
      fetchEarthquakes().catch(
        (): FeatureCollection => ({ type: 'FeatureCollection', features: [] })
      ),
    ]);

    onStatus(`Loaded ${quakes.features.length.toLocaleString()} live USGS events + ${plates.features.length} plate segments`);

    map.addSource(PLATES_SRC_ID, { type: 'geojson', data: plates });
    if (map.getSource(SOURCE_ID)) {
      (map.getSource(SOURCE_ID) as GeoJSONSource).setData(quakes);
    } else {
      map.addSource(SOURCE_ID, { type: 'geojson', data: quakes });
    }

    const minMag = Number(controls.minMag ?? 3.5);
    const showPlates = Boolean(controls.showPlates ?? true);
    const showHeat = Boolean(controls.heatmap);

    map.addLayer({
      id: PLATES_LAYER_ID,
      type: 'line',
      source: PLATES_SRC_ID,
      layout: { visibility: showPlates ? 'visible' : 'none' },
      paint: {
        'line-color': '#fbbf24',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.1, 6, 2.0],
        'line-opacity': 0.55,
        'line-dasharray': [3, 2],
      },
    });

    map.addLayer({
      id: HEAT_LAYER_ID,
      type: 'heatmap',
      source: SOURCE_ID,
      layout: { visibility: showHeat ? 'visible' : 'none' },
      paint: {
        'heatmap-weight': ['interpolate', ['linear'], ['get', 'mag'], 2.5, 0.1, 6.5, 1],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 1, 0.8, 7, 2.2],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 1, 14, 7, 28],
        'heatmap-opacity': 0.75,
        'heatmap-color': [
          'interpolate',
          ['linear'],
          ['heatmap-density'],
          0, 'rgba(0,0,0,0)',
          0.25, '#3b82f6',
          0.5, '#a855f7',
          0.75, '#f43f5e',
          1, '#fde047',
        ],
      },
    });

    map.addLayer({
      id: GLOW_LAYER_ID,
      type: 'circle',
      source: SOURCE_ID,
      filter: ['>=', ['coalesce', ['get', 'mag'], 0], minMag],
      paint: {
        'circle-radius': [
          'interpolate',
          ['exponential', 1.7],
          ['coalesce', ['get', 'mag'], 2.5],
          2.5, 6,
          4.5, 14,
          6.5, 32,
          8.0, 52,
        ],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'depthKm'], 10],
          0, '#f97316',
          40, '#f43f5e',
          120, '#a855f7',
          300, '#38bdf8',
        ],
        'circle-opacity': 0.22,
        'circle-blur': 0.75,
      },
    });

    map.addLayer({
      id: POINT_LAYER_ID,
      type: 'circle',
      source: SOURCE_ID,
      filter: ['>=', ['coalesce', ['get', 'mag'], 0], minMag],
      paint: {
        'circle-radius': [
          'interpolate',
          ['exponential', 1.65],
          ['coalesce', ['get', 'mag'], 2.5],
          2.5, 2.5,
          4.5, 6,
          6.5, 15,
          8.0, 26,
        ],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'depthKm'], 10],
          0, '#f97316',
          40, '#f43f5e',
          120, '#a855f7',
          300, '#38bdf8',
        ],
        'circle-opacity': 0.9,
        'circle-stroke-color': 'rgba(255,255,255,0.65)',
        'circle-stroke-width': 0.8,
      },
    });

    const handleClick = (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      const p = f.properties;
      const timeStr = p.time ? new Date(Number(p.time)).toUTCString() : 'Unknown';
      onSelect({
        title: String(p.title ?? 'Earthquake'),
        subtitle: String(p.place ?? ''),
        properties: {
          Magnitude: `M ${Number(p.mag ?? 0).toFixed(1)}`,
          'Focal Depth': `${p.depthKm ?? '?'} km`,
          Time: timeStr,
          Alert: String(p.alert || 'None'),
          Tsunami: Number(p.tsunami) ? 'Warning issued' : 'No',
        },
        citation: 'Source: USGS Real-Time GeoJSON Feed',
        url: typeof p.url === 'string' ? p.url : undefined,
      });
    };

    const handleEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', POINT_LAYER_ID, handleClick);
    map.on('mouseenter', POINT_LAYER_ID, handleEnter);
    map.on('mouseleave', POINT_LAYER_ID, handleLeave);

    return {
      update(next) {
        const nextMag = Number(next.minMag ?? 3.5);
        const filter: FilterSpecification = ['>=', ['coalesce', ['get', 'mag'], 0], nextMag];
        if (map.getLayer(POINT_LAYER_ID)) map.setFilter(POINT_LAYER_ID, filter);
        if (map.getLayer(GLOW_LAYER_ID)) map.setFilter(GLOW_LAYER_ID, filter);
        if (map.getLayer(HEAT_LAYER_ID)) {
          map.setLayoutProperty(HEAT_LAYER_ID, 'visibility', next.heatmap ? 'visible' : 'none');
        }
        if (map.getLayer(PLATES_LAYER_ID)) {
          map.setLayoutProperty(PLATES_LAYER_ID, 'visibility', next.showPlates ? 'visible' : 'none');
        }
      },
      cleanup() {
        map.off('click', POINT_LAYER_ID, handleClick);
        map.off('mouseenter', POINT_LAYER_ID, handleEnter);
        map.off('mouseleave', POINT_LAYER_ID, handleLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [POINT_LAYER_ID, GLOW_LAYER_ID, HEAT_LAYER_ID, PLATES_LAYER_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
        if (map.getSource(PLATES_SRC_ID)) map.removeSource(PLATES_SRC_ID);
      },
    };
  },
});
