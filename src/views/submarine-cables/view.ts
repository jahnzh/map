import type { FeatureCollection } from 'geojson';
import type { MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const CABLES_SRC = 'subsea-cables-src';
const LANDINGS_SRC = 'subsea-landings-src';
const CABLE_GLOW = 'subsea-cables-glow';
const CABLE_LINE = 'subsea-cables-line';
const LANDING_DOT = 'subsea-landings-dot';

export default defineView({
  id: 'submarine-cables',
  category: 'infrastructure',
  order: 2,
  title: 'Global Submarine Internet Cables',
  shortTitle: 'Submarine Cables',
  badge: 'TeleGeography',
  subtitle:
    'The physical fiber-optic skeleton carrying ~99% of intercontinental internet traffic + landing stations.',
  tags: ['internet', 'infrastructure', 'cables', 'geopolitics'],
  source: {
    label: 'TeleGeography Submarine Cable Map',
    url: 'https://www.submarinecablemap.com/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [24, 24], zoom: 2.0, pitch: 8 },
  },
  controls: [
    {
      id: 'showLandings',
      type: 'toggle',
      label: 'Landing Stations (1,900+)',
      defaultValue: true,
    },
    {
      id: 'glow',
      type: 'toggle',
      label: 'Fiber Glow Effect',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Subsea Network',
    stops: [
      { color: '#38bdf8', label: 'Fiber Optic Cable (colored by system)' },
      { color: '#ffffff', label: 'Coastal Landing Station' },
    ],
  },
  bookmarks: [
    {
      label: 'Red Sea & Suez Chokepoint',
      description: 'One of the world’s narrowest intercontinental fiber bottlenecks',
      camera: { center: [36.5, 24.5], zoom: 4.8, pitch: 20 },
    },
    {
      label: 'Luzon Strait & South China Sea',
      description: 'Dense Asia-Pacific cable corridor crossing active seismic trenches',
      camera: { center: [120.5, 20.5], zoom: 5.2, pitch: 22 },
    },
    {
      label: 'Singapore & Malacca Nexus',
      description: 'Primary Southeast Asia subsea interconnection hub',
      camera: { center: [103.8, 1.35], zoom: 7.5, pitch: 25 },
    },
    {
      label: 'Trans-Atlantic & Cornwall UK',
      description: 'Highest-capacity subsea corridors linking North America & Europe',
      camera: { center: [-30, 46], zoom: 3.1, pitch: 12 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading TeleGeography subsea cables & landing stations…');
    const [cables, landings] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('submarine-cables.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('submarine-landings.geojson')),
    ]);

    map.addSource(CABLES_SRC, { type: 'geojson', data: cables });
    map.addSource(LANDINGS_SRC, { type: 'geojson', data: landings });

    const showLandings = Boolean(controls.showLandings ?? true);
    const glow = Boolean(controls.glow ?? true);

    map.addLayer({
      id: CABLE_GLOW,
      type: 'line',
      source: CABLES_SRC,
      layout: { visibility: glow ? 'visible' : 'none' },
      paint: {
        'line-color': ['coalesce', ['get', 'color'], '#38bdf8'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 4, 8, 8],
        'line-opacity': 0.22,
        'line-blur': 4,
      },
    });

    map.addLayer({
      id: CABLE_LINE,
      type: 'line',
      source: CABLES_SRC,
      paint: {
        'line-color': ['coalesce', ['get', 'color'], '#38bdf8'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.1, 6, 2.0, 12, 3.2],
        'line-opacity': 0.85,
      },
    });

    map.addLayer({
      id: LANDING_DOT,
      type: 'circle',
      source: LANDINGS_SRC,
      layout: { visibility: showLandings ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.6, 5, 3.2, 10, 5.5],
        'circle-color': '#ffffff',
        'circle-opacity': 0.85,
        'circle-stroke-color': '#0ea5e9',
        'circle-stroke-width': 0.9,
      },
    });

    onStatus(`${cables.features.length.toLocaleString()} cables · ${landings.features.length.toLocaleString()} landing stations`);

    const onCableClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: String(p.name ?? 'Submarine Cable'),
        subtitle: 'Subsea Fiber System',
        properties: { 'System ID': String(p.id ?? '') },
        citation: 'Source: TeleGeography Submarine Cable Map',
        url: p.id ? `https://www.submarinecablemap.com/submarine-cable/${p.id}` : undefined,
      });
    };

    const onLandingClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: String(p.name ?? 'Landing Station'),
        subtitle: 'Submarine Cable Landing Point',
        properties: { 'Location ID': String(p.id ?? '') },
        citation: 'Source: TeleGeography',
        url: p.id ? `https://www.submarinecablemap.com/landing-point/${p.id}` : undefined,
      });
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', CABLE_LINE, onCableClick);
    map.on('click', LANDING_DOT, onLandingClick);
    map.on('mouseenter', CABLE_LINE, onEnter);
    map.on('mouseleave', CABLE_LINE, onLeave);
    map.on('mouseenter', LANDING_DOT, onEnter);
    map.on('mouseleave', LANDING_DOT, onLeave);

    return {
      update(next) {
        if (map.getLayer(LANDING_DOT)) {
          map.setLayoutProperty(LANDING_DOT, 'visibility', next.showLandings ? 'visible' : 'none');
        }
        if (map.getLayer(CABLE_GLOW)) {
          map.setLayoutProperty(CABLE_GLOW, 'visibility', next.glow ? 'visible' : 'none');
        }
      },
      cleanup() {
        map.off('click', CABLE_LINE, onCableClick);
        map.off('click', LANDING_DOT, onLandingClick);
        map.off('mouseenter', CABLE_LINE, onEnter);
        map.off('mouseleave', CABLE_LINE, onLeave);
        map.off('mouseenter', LANDING_DOT, onEnter);
        map.off('mouseleave', LANDING_DOT, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [LANDING_DOT, CABLE_LINE, CABLE_GLOW]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(LANDINGS_SRC)) map.removeSource(LANDINGS_SRC);
        if (map.getSource(CABLES_SRC)) map.removeSource(CABLES_SRC);
      },
    };
  },
});
