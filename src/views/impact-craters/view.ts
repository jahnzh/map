import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const CRATERS_SRC = 'impact-craters-src';
const METEORITES_SRC = 'meteorite-falls-src';

const MET_HEAT_LAYER = 'meteorite-falls-heat';
const MET_PTS_LAYER = 'meteorite-falls-pts';
const CRATER_GLOW_LAYER = 'impact-craters-glow';
const CRATER_RING_LAYER = 'impact-craters-ring';
const CRATER_CORE_LAYER = 'impact-craters-core';

function craterFilter(minDiameter: number): FilterSpecification {
  return ['>=', ['coalesce', ['get', 'diameterKm'], 0], minDiameter];
}

function meteoriteFilter(observedOnly: boolean): FilterSpecification {
  if (observedOnly) return ['==', ['get', 'f'], 'Fell'];
  return ['has', 'f'];
}

function formatMass(massG: number): string {
  if (!massG || massG <= 0) return 'Unknown';
  if (massG >= 1_000_000) return `${(massG / 1_000_000).toFixed(2)} tonnes`;
  if (massG >= 1_000) return `${(massG / 1_000).toFixed(2)} kg`;
  return `${massG.toLocaleString()} g`;
}

export default defineView({
  id: 'impact-craters',
  category: 'earth',
  order: 22,
  title: 'Impact Craters & Meteorite Landings',
  shortTitle: 'Impact Craters',
  badge: 'Planetary',
  subtitle:
    'All 189 confirmed terrestrial impact structures paired with 10,200+ NASA Meteoritical Bulletin landings — exposing both ancient planetary scars and Antarctic/Saharan recovery bias.',
  tags: ['space', 'craters', 'meteorites', 'asteroids', 'geology', 'planetary'],
  source: {
    label: 'Earth Impact Database + NASA Meteoritical Bulletin',
    url: 'http://www.passc.net/EarthImpactDatabase/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [15, 22], zoom: 2.0, pitch: 10 },
  },
  controls: [
    {
      id: 'layerMode',
      type: 'select',
      label: 'Active Layers',
      defaultValue: 'both',
      options: [
        { value: 'both', label: 'Craters + Meteorites' },
        { value: 'craters', label: 'Confirmed Craters Only' },
        { value: 'meteorites', label: 'Meteorite Landings Only' },
      ],
    },
    {
      id: 'minDiameter',
      type: 'range',
      label: 'Min Crater Diameter',
      min: 0,
      max: 100,
      step: 5,
      defaultValue: 0,
      format: (v) => (v === 0 ? 'All Craters' : `≥ ${v} km`),
    },
    {
      id: 'meteoriteHeat',
      type: 'toggle',
      label: 'Meteorite Recovery Heatmap',
      defaultValue: true,
    },
    {
      id: 'observedOnly',
      type: 'toggle',
      label: 'Observed Falls Only (vs Found)',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Planetary Impacts & Recovery',
    stops: [
      { color: '#f43f5e', label: 'Large Impact Crater (≥ 50 km)' },
      { color: '#fbbf24', label: 'Confirmed Crater (< 50 km)' },
      { color: '#c084fc', label: 'Observed Meteorite Fall ("Fell")' },
      { color: '#22d3ee', label: 'Desert / Ice Meteorite Find' },
    ],
  },
  bookmarks: [
    {
      label: 'Chicxulub Crater (Yucatán)',
      description: 'Buried 150 km K–Pg extinction impact structure off northern Yucatán',
      camera: { center: [-89.5, 21.3], zoom: 5.8, pitch: 22 },
    },
    {
      label: 'Nördlinger Ries (Germany)',
      description: '24 km Miocene crater in Bavaria paired with the binary Steinheim Basin',
      camera: { center: [10.55, 48.88], zoom: 7.4, pitch: 28 },
    },
    {
      label: 'Vredefort Dome (South Africa)',
      description: 'Earth’s largest confirmed impact structure (~160–300 km, 2.02 billion years old)',
      camera: { center: [27.5, -27.0], zoom: 6.2, pitch: 24 },
    },
    {
      label: 'Antarctic Meteorite Fields',
      description: 'Blue-ice stranding zones concentrating thousands of dark meteorites against white ice',
      camera: { center: [158.0, -76.5], zoom: 3.4, pitch: 18 },
    },
    {
      label: 'Sahara & Oman Desert Finds',
      description: 'Hyper-arid deflation plains preserving ancient stony and iron meteorites',
      camera: { center: [30.0, 22.0], zoom: 3.3, pitch: 12 },
    },
    {
      label: 'Barringer Crater (Arizona)',
      description: 'Classic 1.2 km bowl-shaped Meteor Crater excavated ~50,000 years ago',
      camera: { center: [-111.02, 35.03], zoom: 8.2, pitch: 30 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading Earth Impact Database + NASA Meteoritical Bulletin…');

    const [craters, meteorites] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('impact-craters.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('meteorite-falls.geojson')),
    ]);

    map.addSource(CRATERS_SRC, { type: 'geojson', data: craters });
    map.addSource(METEORITES_SRC, { type: 'geojson', data: meteorites });

    const layerMode = String(controls.layerMode ?? 'both');
    const minDiam = Number(controls.minDiameter ?? 0);
    const showHeat = Boolean(controls.meteoriteHeat ?? true);
    const observedOnly = Boolean(controls.observedOnly);

    const showCraters = layerMode !== 'meteorites';
    const showMeteorites = layerMode !== 'craters';

    map.addLayer({
      id: MET_HEAT_LAYER,
      type: 'heatmap',
      source: METEORITES_SRC,
      filter: meteoriteFilter(observedOnly),
      layout: { visibility: showMeteorites && showHeat ? 'visible' : 'none' },
      paint: {
        'heatmap-weight': ['case', ['==', ['get', 'f'], 'Fell'], 0.85, 0.45],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 1, 0.85, 6, 1.9],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 1, 12, 6, 24],
        'heatmap-opacity': 0.65,
        'heatmap-color': [
          'interpolate',
          ['linear'],
          ['heatmap-density'],
          0, 'rgba(0,0,0,0)',
          0.2, 'rgba(34,211,238,0.45)',
          0.45, '#38bdf8',
          0.7, '#a855f7',
          1.0, '#f472b6',
        ],
      },
    });

    map.addLayer({
      id: MET_PTS_LAYER,
      type: 'circle',
      source: METEORITES_SRC,
      filter: meteoriteFilter(observedOnly),
      layout: { visibility: showMeteorites ? 'visible' : 'none' },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1.5, ['case', ['==', ['get', 'f'], 'Fell'], 2.4, 1.4],
          6, ['case', ['==', ['get', 'f'], 'Fell'], 4.8, 3.0],
          10, ['case', ['==', ['get', 'f'], 'Fell'], 7.5, 5.0],
        ],
        'circle-color': ['case', ['==', ['get', 'f'], 'Fell'], '#c084fc', '#22d3ee'],
        'circle-opacity': ['case', ['==', ['get', 'f'], 'Fell'], 0.88, 0.52],
        'circle-stroke-color': 'rgba(255,255,255,0.45)',
        'circle-stroke-width': ['case', ['==', ['get', 'f'], 'Fell'], 0.7, 0],
      },
    });

    map.addLayer({
      id: CRATER_GLOW_LAYER,
      type: 'circle',
      source: CRATERS_SRC,
      filter: craterFilter(minDiam),
      layout: { visibility: showCraters ? 'visible' : 'none' },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'diameterKm'], 1],
          0, 8,
          10, 14,
          40, 22,
          100, 32,
          180, 44,
        ],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'diameterKm'], 1],
          1, '#fbbf24',
          25, '#f97316',
          70, '#f43f5e',
        ],
        'circle-opacity': 0.22,
        'circle-blur': 0.65,
      },
    });

    map.addLayer({
      id: CRATER_RING_LAYER,
      type: 'circle',
      source: CRATERS_SRC,
      filter: craterFilter(minDiam),
      layout: { visibility: showCraters ? 'visible' : 'none' },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'diameterKm'], 1],
          0, 4.2,
          10, 7.5,
          40, 13,
          100, 20,
          180, 28,
        ],
        'circle-color': 'rgba(244, 63, 94, 0.14)',
        'circle-stroke-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'diameterKm'], 1],
          1, '#fbbf24',
          25, '#fb923c',
          60, '#f43f5e',
        ],
        'circle-stroke-width': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'diameterKm'], 1],
          1, 1.4,
          50, 2.2,
          150, 2.8,
        ],
        'circle-stroke-opacity': 0.95,
      },
    });

    map.addLayer({
      id: CRATER_CORE_LAYER,
      type: 'circle',
      source: CRATERS_SRC,
      filter: craterFilter(minDiam),
      layout: { visibility: showCraters ? 'visible' : 'none' },
      paint: {
        'circle-radius': 2.3,
        'circle-color': '#fef08a',
        'circle-opacity': 0.95,
      },
    });

    onStatus(
      `${craters.features.length} confirmed impact craters + ${meteorites.features.length.toLocaleString()} NASA meteorite landings loaded`
    );

    const handleCraterClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const exposed = p.exposed === true || p.exposed === 'true';
      onSelect({
        title: `${String(p.name ?? 'Impact Crater')} Crater`,
        subtitle: `${p.diameterKm ?? '?'} km diameter · ${p.country ?? ''}`,
        properties: {
          Diameter: `${p.diameterKm ?? '?'} km`,
          'Age (Ma)': `${p.ageMa ?? 'Unknown'} Ma`,
          'Surface Exposure': exposed ? 'Exposed at surface' : 'Buried structure',
          'Target Rock': String(p.targetRock ?? 'Unknown'),
          Location: String(p.country ?? 'Unknown'),
          Notes: String(p.notes ?? ''),
        },
        citation: 'Source: Earth Impact Database (Planetary & Space Science Centre)',
        url: typeof p.url === 'string' && p.url ? p.url : undefined,
      });
    };

    const handleMeteoriteClick = (e: MapLayerMouseEvent) => {
      // Let crater clicks take priority if overlapping
      const craterHits = map.queryRenderedFeatures(e.point, { layers: [CRATER_RING_LAYER] });
      if (craterHits.length > 0) return;
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const isFell = p.f === 'Fell';
      onSelect({
        title: String(p.n ?? 'Meteorite'),
        subtitle: `${isFell ? 'Observed Fall' : 'Meteorite Find'} · Class ${p.c ?? 'Unknown'}`,
        properties: {
          'Recovery Type': isFell ? 'Fell (witnessed descent)' : 'Found (recovered on ground)',
          Classification: String(p.c ?? 'Unknown'),
          Mass: formatMass(Number(p.m ?? 0)),
          Year: p.y ? String(p.y) : 'Unknown',
        },
        citation: 'Source: NASA Meteoritical Bulletin Database',
      });
    };

    const handleEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', CRATER_RING_LAYER, handleCraterClick);
    map.on('click', MET_PTS_LAYER, handleMeteoriteClick);
    for (const lyr of [CRATER_RING_LAYER, MET_PTS_LAYER]) {
      map.on('mouseenter', lyr, handleEnter);
      map.on('mouseleave', lyr, handleLeave);
    }

    return {
      update(next) {
        const mode = String(next.layerMode ?? 'both');
        const nextMinD = Number(next.minDiameter ?? 0);
        const nextHeat = Boolean(next.meteoriteHeat ?? true);
        const nextObs = Boolean(next.observedOnly);

        const nextShowC = mode !== 'meteorites';
        const nextShowM = mode !== 'craters';

        for (const id of [CRATER_GLOW_LAYER, CRATER_RING_LAYER, CRATER_CORE_LAYER]) {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', nextShowC ? 'visible' : 'none');
            map.setFilter(id, craterFilter(nextMinD));
          }
        }
        if (map.getLayer(MET_PTS_LAYER)) {
          map.setLayoutProperty(MET_PTS_LAYER, 'visibility', nextShowM ? 'visible' : 'none');
          map.setFilter(MET_PTS_LAYER, meteoriteFilter(nextObs));
        }
        if (map.getLayer(MET_HEAT_LAYER)) {
          map.setLayoutProperty(MET_HEAT_LAYER, 'visibility', nextShowM && nextHeat ? 'visible' : 'none');
          map.setFilter(MET_HEAT_LAYER, meteoriteFilter(nextObs));
        }
      },
      cleanup() {
        map.off('click', CRATER_RING_LAYER, handleCraterClick);
        map.off('click', MET_PTS_LAYER, handleMeteoriteClick);
        for (const lyr of [CRATER_RING_LAYER, MET_PTS_LAYER]) {
          map.off('mouseenter', lyr, handleEnter);
          map.off('mouseleave', lyr, handleLeave);
        }
        map.getCanvas().style.cursor = '';
        for (const id of [CRATER_CORE_LAYER, CRATER_RING_LAYER, CRATER_GLOW_LAYER, MET_PTS_LAYER, MET_HEAT_LAYER]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(CRATERS_SRC)) map.removeSource(CRATERS_SRC);
        if (map.getSource(METEORITES_SRC)) map.removeSource(METEORITES_SRC);
      },
    };
  },
});
