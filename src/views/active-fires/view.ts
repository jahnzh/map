import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'nasa-fires-src';
const HEAT_ID = 'nasa-fires-heat';
const DOT_ID = 'nasa-fires-dots';

function buildFilter(minFrp: number, minConf: number): FilterSpecification {
  return [
    'all',
    ['>=', ['coalesce', ['get', 'frp'], 0], minFrp],
    ['>=', ['coalesce', ['get', 'conf'], 0], minConf],
  ];
}

export default defineView({
  id: 'active-fires',
  category: 'earth',
  order: 7,
  title: 'Active Global Wildfires & Thermal Anomalies',
  shortTitle: 'Active Wildfires',
  badge: 'NASA FIRMS',
  subtitle:
    'Satellite-detected 24-hour global fire hotspots from NASA MODIS C6.1, sized by Fire Radiative Power (MW).',
  tags: ['wildfires', 'fires', 'nasa', 'thermal', 'earth'],
  source: {
    label: 'NASA FIRMS MODIS C6.1 Global 24h Active Fires',
    url: 'https://firms.modaps.eosdis.nasa.gov/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [22, 4], zoom: 2.2, pitch: 8 },
  },
  controls: [
    {
      id: 'minFrp',
      type: 'range',
      label: 'Min Fire Power (FRP MW)',
      min: 0,
      max: 120,
      step: 5,
      defaultValue: 10,
      format: (v) => `${v}+ MW`,
    },
    {
      id: 'minConf',
      type: 'range',
      label: 'Satellite Confidence',
      min: 0,
      max: 90,
      step: 10,
      defaultValue: 50,
      format: (v) => `${v}%+`,
    },
    {
      id: 'heatmap',
      type: 'toggle',
      label: 'Thermal Heatmap Glow',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Fire Radiative Power (MW)',
    gradient: 'linear-gradient(90deg, #f97316, #ef4444, #facc15, #ffffff)',
    stops: [
      { color: '#f97316', label: 'Low (<20 MW)' },
      { color: '#ef4444', label: 'Intense (80 MW)' },
      { color: '#fef08a', label: 'Extreme (250+ MW)' },
    ],
  },
  bookmarks: [
    {
      label: 'Sub-Saharan Savanna Belt',
      description: 'Seasonal agricultural and savanna burning visible from orbit',
      camera: { center: [22.0, 5.0], zoom: 3.8, pitch: 12 },
    },
    {
      label: 'Amazon & Cerrado Frontier',
      description: 'Deforestation and dry-season thermal clusters across South America',
      camera: { center: [-55.0, -10.5], zoom: 4.1, pitch: 12 },
    },
    {
      label: 'Australian Outback',
      description: 'Bushfire and prescribed burn fronts across northern & western Australia',
      camera: { center: [134.0, -21.0], zoom: 4.1, pitch: 12 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading NASA FIRMS MODIS 24h global fire detections…');
    const data = await fetchCachedJson<FeatureCollection>(dataUrl('active-fires.geojson'));
    map.addSource(SRC_ID, { type: 'geojson', data });

    const filter = buildFilter(Number(controls.minFrp ?? 10), Number(controls.minConf ?? 50));

    map.addLayer({
      id: HEAT_ID,
      type: 'heatmap',
      source: SRC_ID,
      filter,
      layout: { visibility: controls.heatmap ? 'visible' : 'none' },
      paint: {
        'heatmap-weight': ['interpolate', ['linear'], ['get', 'frp'], 0, 0.2, 150, 1],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 1, 0.9, 8, 2.2],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 1, 10, 8, 24],
        'heatmap-opacity': 0.72,
        'heatmap-color': [
          'interpolate',
          ['linear'],
          ['heatmap-density'],
          0, 'rgba(0,0,0,0)',
          0.25, '#9a3412',
          0.5, '#ea580c',
          0.75, '#f59e0b',
          1, '#fef08a',
        ],
      },
    });

    map.addLayer({
      id: DOT_ID,
      type: 'circle',
      source: SRC_ID,
      filter,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'frp'], 0, 1.8, 50, 3.8, 250, 7.5],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['get', 'frp'],
          5, '#f97316',
          60, '#ef4444',
          200, '#fef08a',
        ],
        'circle-opacity': 0.85,
      },
    });

    onStatus(`${data.features.length.toLocaleString()} satellite thermal hotspots loaded`);

    const onClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: `Thermal Hotspot (${p.frp} MW)`,
        subtitle: `Detected ${p.d} (${p.dn === 'N' ? 'Night pass' : 'Day pass'})`,
        properties: {
          'Fire Radiative Power': `${p.frp} MW`,
          Brightness: `${p.b} K`,
          Confidence: `${p.conf}%`,
          Date: String(p.d ?? ''),
        },
        citation: 'Source: NASA FIRMS MODIS C6.1',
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
        const f = buildFilter(Number(next.minFrp ?? 10), Number(next.minConf ?? 50));
        if (map.getLayer(DOT_ID)) map.setFilter(DOT_ID, f);
        if (map.getLayer(HEAT_ID)) {
          map.setFilter(HEAT_ID, f);
          map.setLayoutProperty(HEAT_ID, 'visibility', next.heatmap ? 'visible' : 'none');
        }
      },
      cleanup() {
        map.off('click', DOT_ID, onClick);
        map.off('mouseenter', DOT_ID, onEnter);
        map.off('mouseleave', DOT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [DOT_ID, HEAT_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
