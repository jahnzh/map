import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const LIGHTS_SRC = 'dark-sky-black-marble-src';
const LIGHTS_LAYER = 'dark-sky-black-marble-layer';

const PARKS_SRC = 'dark-sky-parks-src';
const OBS_SRC = 'dark-sky-observatories-src';

const PARK_HALO = 'dark-sky-parks-halo';
const PARK_DOT = 'dark-sky-parks-dot';

const OBS_RING = 'dark-sky-obs-ring';
const OBS_DOT = 'dark-sky-obs-dot';

function buildObsFilter(obsKind: string): FilterSpecification | null {
  if (obsKind === 'all') return null;
  return ['==', ['get', 'kind'], obsKind];
}

export default defineView({
  id: 'dark-sky-observatories',
  category: 'outdoors',
  order: 34,
  title: 'Dark-Sky Reserves & World Observatories',
  shortTitle: 'Dark Skies & Observatories',
  badge: 'Stargazing',
  subtitle:
    'Certified International Dark Sky Places and world-class optical, radio & neutrino observatories overlaid on NASA VIIRS nighttime light pollution.',
  tags: ['astronomy', 'stargazing', 'dark-sky', 'observatories', 'night', 'light-pollution'],
  source: {
    label: 'DarkSky International + Major Observatories + NASA VIIRS Black Marble',
    url: 'https://darksky.org/what-we-do/international-dark-sky-places/',
  },
  stage: {
    basemap: 'dark-nolabels',
    projection: 'globe',
    terrain: false,
    camera: { center: [-18, 22], zoom: 2.2, pitch: 12 },
  },
  controls: [
    {
      id: 'lightsOpacity',
      type: 'range',
      label: 'Light Pollution Layer Opacity',
      min: 0.0,
      max: 1.0,
      step: 0.05,
      defaultValue: 0.78,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      id: 'showParks',
      type: 'toggle',
      label: 'DarkSky Certified Places',
      defaultValue: true,
    },
    {
      id: 'showObservatories',
      type: 'toggle',
      label: 'Major Observatories',
      defaultValue: true,
    },
    {
      id: 'obsKind',
      type: 'select',
      label: 'Observatory Type',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Observatories' },
        { value: 'Optical / IR', label: 'Optical & IR' },
        { value: 'Radio / mm', label: 'Radio & Millimeter' },
        { value: 'Gravitational / Neutrino', label: 'Gravitational & Neutrino' },
      ],
    },
  ],
  legend: {
    title: 'Night Skies & Telescopes',
    gradient: 'linear-gradient(90deg, #050811, #1e3a5f, #f59e0b, #fef9c3)',
    stops: [
      { color: '#34d399', label: 'DarkSky Sanctuary / Park (Emerald Halo)' },
      { color: '#818cf8', label: 'DarkSky Reserve / Community (Indigo Halo)' },
      { color: '#38bdf8', label: 'Optical / Infrared Observatory' },
      { color: '#fbbf24', label: 'Radio / Millimeter Observatory' },
      { color: '#f472b6', label: 'Gravitational Wave / Neutrino Facility' },
    ],
  },
  bookmarks: [
    {
      label: 'Atacama Desert (ALMA, VLT, ELT)',
      description: 'Earth’s driest, darkest high-altitude window onto the southern cosmos',
      camera: { center: [-69.8, -26.8], zoom: 5.2, pitch: 22 },
    },
    {
      label: 'Mauna Kea (Hawaiʻi)',
      description: '4,207 m Pacific volcanic summit rising above 40% of Earth’s atmosphere',
      camera: { center: [-155.5, 19.85], zoom: 7.4, pitch: 28 },
    },
    {
      label: 'Canary Islands (La Palma & Teide)',
      description: 'Protected Starlight Reserves & Gran Telescopio Canarias above the trade-wind clouds',
      camera: { center: [-16.9, 28.45], zoom: 7.4, pitch: 24 },
    },
    {
      label: 'US Southwest Dark-Sky Belt',
      description: 'Colorado Plateau national parks, Big Bend Reserve, VLA, Kitt Peak & McDonald',
      camera: { center: [-111.2, 36.2], zoom: 5.0, pitch: 20 },
    },
    {
      label: 'Europe Dark Pockets (Westhavelland / Rhön / Kerry)',
      description: 'Rare dark-sky refuges carved between Europe’s brightest metropolitan light domes',
      camera: { center: [3.0, 50.2], zoom: 4.5, pitch: 18 },
    },
    {
      label: 'Aoraki Mackenzie (New Zealand)',
      description: 'Bortle Class 1 Southern Hemisphere reserve & Mount John Observatory',
      camera: { center: [170.5, -43.9], zoom: 6.2, pitch: 24 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading NASA VIIRS night lights, DarkSky places & observatories…');

    const [parks, observatories] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('dark-sky-parks.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('observatories.geojson')),
    ]);

    if (!map.getStyle()) {
      return { cleanup() {} };
    }

    const lightsOpacity = Number(controls.lightsOpacity ?? 0.78);
    const showParks = Boolean(controls.showParks ?? true);
    const showObs = Boolean(controls.showObservatories ?? true);
    const obsKind = String(controls.obsKind ?? 'all');

    // NASA VIIRS Black Marble light pollution base overlay
    map.addSource(LIGHTS_SRC, {
      type: 'raster',
      tiles: [
        'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png',
      ],
      tileSize: 256,
      maxzoom: 8,
      attribution: 'NASA EOSDIS GIBS VIIRS Black Marble',
    });

    map.addLayer({
      id: LIGHTS_LAYER,
      type: 'raster',
      source: LIGHTS_SRC,
      paint: {
        'raster-opacity': lightsOpacity,
        'raster-contrast': 0.18,
      },
    });

    map.addSource(PARKS_SRC, { type: 'geojson', data: parks });
    map.addSource(OBS_SRC, { type: 'geojson', data: observatories });

    const parkVis = showParks ? 'visible' : 'none';
    const obsVis = showObs ? 'visible' : 'none';
    const obsFilter = buildObsFilter(obsKind);

    // Emerald & indigo protective dark-sky halos sitting inside black voids
    map.addLayer({
      id: PARK_HALO,
      type: 'circle',
      source: PARKS_SRC,
      layout: { visibility: parkVis },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1.5,
          ['match', ['get', 'designation'], 'Reserve', 9, 'Sanctuary', 9.5, 7],
          6,
          ['match', ['get', 'designation'], 'Reserve', 16, 'Sanctuary', 17, 12],
          10,
          ['match', ['get', 'designation'], 'Reserve', 24, 'Sanctuary', 25, 18],
        ],
        'circle-color': [
          'match',
          ['get', 'designation'],
          'Sanctuary', '#10b981',
          'Reserve', '#6366f1',
          'Park', '#14b8a6',
          'Community', '#818cf8',
          '#34d399',
        ],
        'circle-opacity': 0.24,
        'circle-blur': 0.65,
      },
    });

    // Crisp DarkSky place marker with subtle luminous ring
    map.addLayer({
      id: PARK_DOT,
      type: 'circle',
      source: PARKS_SRC,
      layout: { visibility: parkVis },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 3.0, 6, 5.2, 10, 7.5],
        'circle-color': [
          'match',
          ['get', 'designation'],
          'Sanctuary', '#34d399',
          'Reserve', '#818cf8',
          'Park', '#2dd4bf',
          'Community', '#a5b4fc',
          '#34d399',
        ],
        'circle-opacity': 0.9,
        'circle-stroke-color': 'rgba(236, 253, 245, 0.8)',
        'circle-stroke-width': 1.1,
      },
    });

    // Outer precision reticle ring for major observatories
    map.addLayer({
      id: OBS_RING,
      type: 'circle',
      source: OBS_SRC,
      ...(obsFilter ? { filter: obsFilter } : {}),
      layout: { visibility: obsVis },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 6.2, 6, 10.5, 10, 14.5],
        'circle-color': 'rgba(0, 0, 0, 0)',
        'circle-stroke-color': [
          'match',
          ['get', 'kind'],
          'Optical / IR', '#38bdf8',
          'Radio / mm', '#fbbf24',
          'Gravitational / Neutrino', '#f472b6',
          '#38bdf8',
        ],
        'circle-stroke-width': 1.6,
        'circle-stroke-opacity': 0.82,
      },
    });

    // Crisp star-core observatory marker
    map.addLayer({
      id: OBS_DOT,
      type: 'circle',
      source: OBS_SRC,
      ...(obsFilter ? { filter: obsFilter } : {}),
      layout: { visibility: obsVis },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 3.3, 6, 5.4, 10, 7.6],
        'circle-color': '#ffffff',
        'circle-stroke-color': [
          'match',
          ['get', 'kind'],
          'Optical / IR', '#0ea5e9',
          'Radio / mm', '#f59e0b',
          'Gravitational / Neutrino', '#ec4899',
          '#0ea5e9',
        ],
        'circle-stroke-width': 2.2,
      },
    });

    const updateStatus = (parksOn: boolean, obsOn: boolean, kind: string) => {
      const visibleObs = obsOn
        ? observatories.features.filter((f) => kind === 'all' || f.properties?.kind === kind).length
        : 0;
      const pText = parksOn ? `${parks.features.length} DarkSky places` : 'DarkSky places hidden';
      const oText = obsOn
        ? `${visibleObs} observatories${kind !== 'all' ? ` (${kind})` : ''}`
        : 'observatories hidden';
      onStatus(`NASA VIIRS Black Marble · ${pText} · ${oText}`);
    };

    updateStatus(showParks, showObs, obsKind);

    const onMapClick = (e: MapLayerMouseEvent) => {
      const hitLayers: string[] = [];
      if (map.getLayer(OBS_DOT)) hitLayers.push(OBS_DOT);
      if (map.getLayer(OBS_RING)) hitLayers.push(OBS_RING);
      if (map.getLayer(PARK_DOT)) hitLayers.push(PARK_DOT);
      if (hitLayers.length === 0) return;

      const hits = map.queryRenderedFeatures(e.point, { layers: hitLayers });
      if (!hits.length) return;

      // Prioritize observatories when co-located with a DarkSky Reserve
      const obsHit = hits.find((h) => h.layer.id === OBS_DOT || h.layer.id === OBS_RING);
      if (obsHit?.properties) {
        const p = obsHit.properties;
        onSelect({
          title: String(p.name ?? 'Observatory'),
          subtitle: `${p.kind ?? 'Observatory'} · ${p.country ?? ''}`,
          properties: {
            'Observatory Type': String(p.kind ?? ''),
            Country: String(p.country ?? ''),
            Elevation: `${Number(p.elevM ?? 0).toLocaleString()} m`,
            'Aperture / Instrument': String(p.aperture ?? ''),
            Highlights: String(p.highlights ?? ''),
          },
          citation: 'Source: International Observatory Registry & NASA Black Marble',
        });
        return;
      }

      const parkHit = hits.find((h) => h.layer.id === PARK_DOT);
      if (parkHit?.properties) {
        const p = parkHit.properties;
        const area = Number(p.areaKm2 ?? 0);
        const areaText = area >= 10 ? `${Math.round(area).toLocaleString()} km²` : `${area} km²`;
        onSelect({
          title: String(p.name ?? 'Dark Sky Place'),
          subtitle: `International Dark Sky ${p.designation ?? 'Place'} · ${p.bortle ?? ''}`,
          properties: {
            Designation: `Dark Sky ${String(p.designation ?? 'Place')}`,
            Country: String(p.country ?? ''),
            'Sky Quality (Bortle)': String(p.bortle ?? ''),
            'Year Certified': Number(p.yearCertified ?? 0),
            'Protected Area': areaText,
          },
          citation: 'Source: DarkSky International / Starlight Foundation',
          url: 'https://darksky.org/what-we-do/international-dark-sky-places/',
        });
      }
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', onMapClick);
    for (const layerId of [OBS_DOT, OBS_RING, PARK_DOT]) {
      map.on('mouseenter', layerId, onEnter);
      map.on('mouseleave', layerId, onLeave);
    }

    return {
      update(next) {
        const nextOpacity = Number(next.lightsOpacity ?? 0.78);
        const nextParks = Boolean(next.showParks ?? true);
        const nextObs = Boolean(next.showObservatories ?? true);
        const nextKind = String(next.obsKind ?? 'all');

        if (map.getLayer(LIGHTS_LAYER)) {
          map.setPaintProperty(LIGHTS_LAYER, 'raster-opacity', nextOpacity);
        }

        const pVis = nextParks ? 'visible' : 'none';
        for (const id of [PARK_HALO, PARK_DOT]) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', pVis);
        }

        const oVis = nextObs ? 'visible' : 'none';
        const oFilter = buildObsFilter(nextKind);
        for (const id of [OBS_RING, OBS_DOT]) {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', oVis);
            // null clears the filter back to "all observatories"
            map.setFilter(id, oFilter ?? null);
          }
        }

        updateStatus(nextParks, nextObs, nextKind);
      },
      cleanup() {
        map.off('click', onMapClick);
        for (const layerId of [OBS_DOT, OBS_RING, PARK_DOT]) {
          map.off('mouseenter', layerId, onEnter);
          map.off('mouseleave', layerId, onLeave);
        }
        map.getCanvas().style.cursor = '';
        for (const id of [OBS_DOT, OBS_RING, PARK_DOT, PARK_HALO, LIGHTS_LAYER]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const src of [OBS_SRC, PARKS_SRC, LIGHTS_SRC]) {
          if (map.getSource(src)) map.removeSource(src);
        }
      },
    };
  },
});
