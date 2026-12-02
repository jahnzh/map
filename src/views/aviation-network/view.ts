import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const AIRPORTS_SRC = 'openflights-airports-src';
const ROUTES_SRC = 'openflights-routes-src';
const ROUTES_LAYER = 'openflights-routes-line';
const AIRPORTS_LAYER = 'openflights-airports-dots';

export default defineView({
  id: 'aviation-network',
  category: 'infrastructure',
  order: 4,
  title: 'Global Aviation Network (OpenFlights)',
  shortTitle: 'Aviation Network',
  badge: 'OpenFlights',
  subtitle:
    '3,200+ commercial airports and the world’s 650 busiest great-circle airline corridors.',
  tags: ['aviation', 'flights', 'airports', 'transport', 'arcs'],
  source: {
    label: 'OpenFlights Airports & Routes Database',
    url: 'https://openflights.org/data.html',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [-25, 36], zoom: 2.0, pitch: 12 },
  },
  controls: [
    {
      id: 'showRoutes',
      type: 'toggle',
      label: 'Top 650 Air Corridors',
      defaultValue: true,
    },
    {
      id: 'intlOnly',
      type: 'toggle',
      label: 'International Corridors Only',
      defaultValue: false,
    },
    {
      id: 'minRoutes',
      type: 'range',
      label: 'Min Airport Connections',
      min: 1,
      max: 250,
      step: 10,
      defaultValue: 20,
      format: (v) => `${v}+ routes`,
    },
  ],
  legend: {
    title: 'Airspace Network',
    stops: [
      { color: '#38bdf8', label: 'International Corridor' },
      { color: '#a855f7', label: 'Domestic Corridor' },
      { color: '#f59e0b', label: 'Major Global Hub (200+ routes)' },
    ],
  },
  bookmarks: [
    {
      label: 'North Atlantic Tracks',
      description: 'Busiest oceanic air bridge between North America and Europe',
      camera: { center: [-36, 48], zoom: 3.1, pitch: 18 },
    },
    {
      label: 'Middle East Super-Connectors',
      description: 'Dubai, Doha & Istanbul linking Europe, Asia and Africa',
      camera: { center: [46, 29], zoom: 4.1, pitch: 15 },
    },
    {
      label: 'East Asia Golden Triangle',
      description: 'Tokyo, Seoul, Shanghai, Taipei, Hong Kong & Singapore hubs',
      camera: { center: [122, 26], zoom: 3.6, pitch: 15 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading OpenFlights airports & busiest flight corridors…');
    const [airports, routes] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('airports.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('flight-routes.geojson')),
    ]);

    map.addSource(AIRPORTS_SRC, { type: 'geojson', data: airports });
    map.addSource(ROUTES_SRC, { type: 'geojson', data: routes });

    const showRoutes = Boolean(controls.showRoutes ?? true);
    const intlOnly = Boolean(controls.intlOnly);
    const minRoutes = Number(controls.minRoutes ?? 20);

    map.addLayer({
      id: ROUTES_LAYER,
      type: 'line',
      source: ROUTES_SRC,
      layout: { visibility: showRoutes ? 'visible' : 'none' },
      filter: intlOnly ? ['==', ['get', 'intl'], 1] : ['>=', ['get', 'k'], 1],
      paint: {
        'line-color': ['case', ['==', ['get', 'intl'], 1], '#38bdf8', '#a855f7'],
        'line-width': ['interpolate', ['linear'], ['get', 'k'], 4, 0.7, 16, 2.2],
        'line-opacity': 0.45,
      },
    });

    map.addLayer({
      id: AIRPORTS_LAYER,
      type: 'circle',
      source: AIRPORTS_SRC,
      filter: ['>=', ['get', 'r'], minRoutes],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'r'], 1, 2, 100, 5, 400, 10],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['get', 'r'],
          10, '#38bdf8',
          150, '#fbbf24',
          400, '#f43f5e',
        ],
        'circle-opacity': 0.88,
        'circle-stroke-color': 'rgba(255,255,255,0.65)',
        'circle-stroke-width': 0.8,
      },
    });

    onStatus(`${airports.features.length.toLocaleString()} airports · ${routes.features.length} top corridors`);

    const onAirportClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: `${p.n} (${p.iata})`,
        subtitle: `${p.ci}, ${p.co}`,
        properties: {
          'IATA Code': String(p.iata),
          'Scheduled Routes': Number(p.r ?? 0).toLocaleString(),
          Country: String(p.co ?? ''),
        },
        citation: 'Source: OpenFlights Database',
      });
    };
    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', AIRPORTS_LAYER, onAirportClick);
    map.on('mouseenter', AIRPORTS_LAYER, onEnter);
    map.on('mouseleave', AIRPORTS_LAYER, onLeave);

    return {
      update(next) {
        if (map.getLayer(ROUTES_LAYER)) {
          map.setLayoutProperty(ROUTES_LAYER, 'visibility', next.showRoutes ? 'visible' : 'none');
          const rFilter: FilterSpecification = next.intlOnly
            ? ['==', ['get', 'intl'], 1]
            : ['>=', ['get', 'k'], 1];
          map.setFilter(ROUTES_LAYER, rFilter);
        }
        if (map.getLayer(AIRPORTS_LAYER)) {
          map.setFilter(AIRPORTS_LAYER, ['>=', ['get', 'r'], Number(next.minRoutes ?? 20)]);
        }
      },
      cleanup() {
        map.off('click', AIRPORTS_LAYER, onAirportClick);
        map.off('mouseenter', AIRPORTS_LAYER, onEnter);
        map.off('mouseleave', AIRPORTS_LAYER, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [AIRPORTS_LAYER, ROUTES_LAYER]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(AIRPORTS_SRC)) map.removeSource(AIRPORTS_SRC);
        if (map.getSource(ROUTES_SRC)) map.removeSource(ROUTES_SRC);
      },
    };
  },
});
