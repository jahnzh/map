import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { TERRAIN_SOURCE_ID } from '../../lib/basemaps';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const TRAILS_SRC = 'thru-hikes-src';
const PASSES_SRC = 'mountain-passes-src';

const TRAIL_GLOW = 'thru-hikes-glow';
const TRAIL_CASING = 'thru-hikes-casing';
const TRAIL_LINE = 'thru-hikes-line';

const PASS_HALO = 'mountain-passes-halo';
const PASS_DOT = 'mountain-passes-dot';

function buildPassFilter(minElev: number, passCategory: string): FilterSpecification {
  const clauses: FilterSpecification[] = [['>=', ['get', 'elevM'], minElev]];
  if (passCategory !== 'all') {
    clauses.push(['==', ['get', 'category'], passCategory]);
  }
  return clauses.length === 1 ? clauses[0] : (['all', ...clauses] as FilterSpecification);
}

export default defineView({
  id: 'thru-hikes-passes',
  category: 'outdoors',
  order: 33,
  title: 'Iconic Thru-Hikes & Mountain Passes',
  shortTitle: 'Thru-Hikes & Passes',
  badge: '3D Terrain',
  subtitle:
    '18 legendary long-distance hiking trails and 42 iconic cycling cols & high-altitude passes draped over live 3D AWS Terrarium DEM terrain.',
  tags: ['hiking', 'trails', 'mountains', 'passes', 'cycling', '3d', 'terrain', 'outdoors'],
  source: {
    label: 'OpenStreetMap / Waymarked Trails + AWS Terrarium 3D DEM',
    url: 'https://hiking.waymarkedtrails.org/',
  },
  stage: {
    basemap: 'satellite',
    projection: 'globe',
    terrain: true,
    camera: { center: [7.6, 45.95], zoom: 7.4, pitch: 54, bearing: 15 },
  },
  controls: [
    {
      id: 'showTrails',
      type: 'toggle',
      label: 'Long-Distance Thru-Hikes',
      defaultValue: true,
    },
    {
      id: 'showPasses',
      type: 'toggle',
      label: 'Mountain Passes & Cols',
      defaultValue: true,
    },
    {
      id: 'minElev',
      type: 'range',
      label: 'Min Pass Elevation (m)',
      min: 0,
      max: 4000,
      step: 250,
      defaultValue: 0,
      format: (v) => (v === 0 ? 'All elevations' : `≥ ${v.toLocaleString()} m`),
    },
    {
      id: 'passCategory',
      type: 'select',
      label: 'Pass Category',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Passes' },
        { value: 'Cycling Monument', label: 'Cycling Monument' },
        { value: 'Alpine Road Pass', label: 'Alpine Road Pass' },
        { value: 'Himalayan / Andean High Pass', label: 'Himalayan & Andean' },
        { value: 'Nordic Scenic Pass', label: 'Nordic Scenic' },
      ],
    },
  ],
  legend: {
    title: 'Trails & Summit Passes',
    stops: [
      { color: '#fbbf24', label: 'High-Alpine / Epic Thru-Hike (≥ 2,500 m)' },
      { color: '#34d399', label: 'Classic Long-Distance Thru-Hike' },
      { color: '#f43f5e', label: 'Cycling Monument (Tour / Giro Col)' },
      { color: '#38bdf8', label: 'Alpine Road Pass' },
      { color: '#c084fc', label: 'Himalayan / Andean High Pass' },
      { color: '#2dd4bf', label: 'Nordic Scenic Pass' },
    ],
  },
  bookmarks: [
    {
      label: 'Tour du Mont Blanc & Alps',
      description: '3-country alpine loop circling Mont Blanc with surrounding Tour de France cols',
      camera: { center: [6.92, 45.88], zoom: 9.2, pitch: 60, bearing: 25 },
    },
    {
      label: 'Trollstigen & Olavsleden (Norway)',
      description: 'Romsdal’s 11-hairpin mountain wall and the medieval St. Olav route across Dovrefjell',
      camera: { center: [8.35, 62.25], zoom: 8.5, pitch: 58, bearing: 18 },
    },
    {
      label: 'Kungsleden (Arctic Sweden)',
      description: '440 km Arctic wilderness spine between Abisko, Kebnekaise, and Hemavan',
      camera: { center: [18.15, 67.85], zoom: 7.2, pitch: 48, bearing: -15 },
    },
    {
      label: 'GR20 Spine (Corsica)',
      description: 'Europe’s most technical granite ridge traverse rising straight from the Mediterranean',
      camera: { center: [9.08, 42.18], zoom: 9.0, pitch: 58, bearing: 145 },
    },
    {
      label: 'Annapurna Circuit & Thorong La',
      description: 'Deep Himalayan gorges climbing to the 5,416 m Thorong La crossing',
      camera: { center: [83.95, 28.68], zoom: 9.5, pitch: 62, bearing: -20 },
    },
    {
      label: 'Dolomites Alta Via 1 & Stelvio',
      description: 'Pale limestone spires of Alta Via 1, Passo Pordoi, and the Ortler Alps',
      camera: { center: [11.95, 46.46], zoom: 9.2, pitch: 60, bearing: -25 },
    },
    {
      label: 'Pacific Crest Trail — High Sierra',
      description: 'Granite passes of the PCT & John Muir Trail from Tioga Pass to Mount Whitney',
      camera: { center: [-118.65, 37.15], zoom: 8.5, pitch: 56, bearing: 35 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading iconic thru-hikes & 3D terrain mountain passes…');

    const [trails, passes] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('thru-hikes.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('mountain-passes.geojson')),
    ]);

    if (!map.getStyle()) {
      return { cleanup() {} };
    }

    if (map.getSource(TERRAIN_SOURCE_ID)) {
      try {
        map.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: 1.5 });
      } catch {
        // ignore if style is mid-transition
      }
    }

    map.addSource(TRAILS_SRC, { type: 'geojson', data: trails });
    map.addSource(PASSES_SRC, { type: 'geojson', data: passes });

    const showTrails = Boolean(controls.showTrails ?? true);
    const showPasses = Boolean(controls.showPasses ?? true);
    const minElev = Number(controls.minElev ?? 0);
    const passCategory = String(controls.passCategory ?? 'all');

    const trailVis = showTrails ? 'visible' : 'none';
    const passVis = showPasses ? 'visible' : 'none';
    const passFilter = buildPassFilter(minElev, passCategory);

    // Outer ambient glow for thru-hikes over satellite relief
    map.addLayer({
      id: TRAIL_GLOW,
      type: 'line',
      source: TRAILS_SRC,
      layout: {
        visibility: trailVis,
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': ['case', ['>=', ['get', 'maxElevM'], 2500], '#f59e0b', '#10b981'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 5.5, 7, 9, 11, 13],
        'line-opacity': 0.34,
        'line-blur': 4,
      },
    });

    // Dark contrast casing so trails stand out cleanly over glaciers & bright alpine rock
    map.addLayer({
      id: TRAIL_CASING,
      type: 'line',
      source: TRAILS_SRC,
      layout: {
        visibility: trailVis,
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': 'rgba(15, 23, 42, 0.78)',
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 3.0, 7, 4.8, 11, 6.4],
      },
    });

    // Vivid core trail ribbon
    map.addLayer({
      id: TRAIL_LINE,
      type: 'line',
      source: TRAILS_SRC,
      layout: {
        visibility: trailVis,
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': ['case', ['>=', ['get', 'maxElevM'], 2500], '#fbbf24', '#34d399'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.8, 7, 3.0, 11, 4.2],
        'line-opacity': 0.96,
      },
    });

    // Subtle elevation-scaled halo under mountain pass summit markers
    map.addLayer({
      id: PASS_HALO,
      type: 'circle',
      source: PASSES_SRC,
      filter: passFilter,
      layout: { visibility: passVis },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          2,
          ['interpolate', ['linear'], ['get', 'elevM'], 800, 6.5, 5800, 10.5],
          8,
          ['interpolate', ['linear'], ['get', 'elevM'], 800, 10.5, 5800, 16.5],
          12,
          ['interpolate', ['linear'], ['get', 'elevM'], 800, 14, 5800, 21],
        ],
        'circle-color': [
          'match',
          ['get', 'category'],
          'Cycling Monument', '#f43f5e',
          'Alpine Road Pass', '#38bdf8',
          'Himalayan / Andean High Pass', '#c084fc',
          'Nordic Scenic Pass', '#2dd4bf',
          '#38bdf8',
        ],
        'circle-opacity': 0.28,
        'circle-blur': 0.45,
      },
    });

    // Crisp pass summit markers
    map.addLayer({
      id: PASS_DOT,
      type: 'circle',
      source: PASSES_SRC,
      filter: passFilter,
      layout: { visibility: passVis },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          2,
          ['interpolate', ['linear'], ['get', 'elevM'], 800, 3.6, 5800, 5.8],
          8,
          ['interpolate', ['linear'], ['get', 'elevM'], 800, 5.8, 5800, 9.2],
          12,
          ['interpolate', ['linear'], ['get', 'elevM'], 800, 7.8, 5800, 11.5],
        ],
        'circle-color': [
          'match',
          ['get', 'category'],
          'Cycling Monument', '#f43f5e',
          'Alpine Road Pass', '#38bdf8',
          'Himalayan / Andean High Pass', '#c084fc',
          'Nordic Scenic Pass', '#2dd4bf',
          '#38bdf8',
        ],
        'circle-opacity': 0.95,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.6,
      },
    });

    const updateStatus = (trailsOn: boolean, passesOn: boolean, elev: number, cat: string) => {
      const visiblePasses = passesOn
        ? passes.features.filter((f) => {
            const p = f.properties ?? {};
            if (Number(p.elevM ?? 0) < elev) return false;
            if (cat !== 'all' && p.category !== cat) return false;
            return true;
          }).length
        : 0;
      const trailPart = trailsOn ? `${trails.features.length} thru-hikes` : 'trails hidden';
      const passPart = passesOn
        ? `${visiblePasses} mountain passes${elev > 0 ? ` (≥ ${elev.toLocaleString()} m)` : ''}`
        : 'passes hidden';
      onStatus(`3D DEM active · ${trailPart} · ${passPart} · Right-drag to tilt`);
    };

    updateStatus(showTrails, showPasses, minElev, passCategory);

    const onMapClick = (e: MapLayerMouseEvent) => {
      const hitLayers: string[] = [];
      if (map.getLayer(PASS_DOT)) hitLayers.push(PASS_DOT);
      if (map.getLayer(TRAIL_LINE)) hitLayers.push(TRAIL_LINE);
      if (hitLayers.length === 0) return;

      const hits = map.queryRenderedFeatures(e.point, { layers: hitLayers });
      if (!hits.length) return;

      // Prioritize mountain pass summit markers if overlapping a trail
      const passHit = hits.find((h) => h.layer.id === PASS_DOT);
      if (passHit?.properties) {
        const p = passHit.properties;
        onSelect({
          title: String(p.name ?? 'Mountain Pass'),
          subtitle: `${p.category ?? 'Mountain Pass'} · ${Number(p.elevM ?? 0).toLocaleString()} m`,
          properties: {
            Elevation: `${Number(p.elevM ?? 0).toLocaleString()} m`,
            'Mountain Range': String(p.range ?? ''),
            Country: String(p.country ?? ''),
            Category: String(p.category ?? ''),
            'Average Grade': `${Number(p.gradePct ?? 0).toFixed(1)}%`,
            'Famous For': String(p.famousFor ?? ''),
          },
          citation: 'Source: Curated Alpine, Cycling & High-Altitude Pass Registry',
        });
        return;
      }

      const trailHit = hits.find((h) => h.layer.id === TRAIL_LINE);
      if (trailHit?.properties) {
        const p = trailHit.properties;
        onSelect({
          title: String(p.name ?? 'Thru-Hike'),
          subtitle: `${p.region ?? ''} · ${Number(p.lengthKm ?? 0).toLocaleString()} km`,
          properties: {
            Country: String(p.country ?? ''),
            Region: String(p.region ?? ''),
            Distance: `${Number(p.lengthKm ?? 0).toLocaleString()} km`,
            'Typical Duration': String(p.days ?? ''),
            'High Point': `${Number(p.maxElevM ?? 0).toLocaleString()} m`,
            Difficulty: String(p.difficulty ?? ''),
            'Best Season': String(p.season ?? ''),
            Highlights: String(p.highlights ?? ''),
          },
          citation: 'Source: OpenStreetMap / Waymarked Trails',
          url: 'https://hiking.waymarkedtrails.org/',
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
    map.on('mouseenter', PASS_DOT, onEnter);
    map.on('mouseleave', PASS_DOT, onLeave);
    map.on('mouseenter', TRAIL_LINE, onEnter);
    map.on('mouseleave', TRAIL_LINE, onLeave);

    return {
      update(next) {
        const nextTrails = Boolean(next.showTrails ?? true);
        const nextPasses = Boolean(next.showPasses ?? true);
        const nextElev = Number(next.minElev ?? 0);
        const nextCat = String(next.passCategory ?? 'all');

        const tVis = nextTrails ? 'visible' : 'none';
        for (const id of [TRAIL_GLOW, TRAIL_CASING, TRAIL_LINE]) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', tVis);
        }

        const pVis = nextPasses ? 'visible' : 'none';
        const pFilter = buildPassFilter(nextElev, nextCat);
        for (const id of [PASS_HALO, PASS_DOT]) {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', pVis);
            map.setFilter(id, pFilter);
          }
        }

        updateStatus(nextTrails, nextPasses, nextElev, nextCat);
      },
      cleanup() {
        map.off('click', onMapClick);
        map.off('mouseenter', PASS_DOT, onEnter);
        map.off('mouseleave', PASS_DOT, onLeave);
        map.off('mouseenter', TRAIL_LINE, onEnter);
        map.off('mouseleave', TRAIL_LINE, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [PASS_DOT, PASS_HALO, TRAIL_LINE, TRAIL_CASING, TRAIL_GLOW]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(PASSES_SRC)) map.removeSource(PASSES_SRC);
        if (map.getSource(TRAILS_SRC)) map.removeSource(TRAILS_SRC);
      },
    };
  },
});
