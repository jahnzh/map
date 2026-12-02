import type { FeatureCollection } from 'geojson';
import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FilterSpecification,
  MapLayerMouseEvent,
} from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'global-rivers-src';
const GLOW_LAYER_ID = 'global-rivers-glow';
const CORE_LAYER_ID = 'global-rivers-core';

const BASIN_COLOR_EXPR: ExpressionSpecification = [
  'match',
  ['get', 'b'],
  'Atlantic', '#38bdf8',
  'Pacific', '#a855f7',
  'Indian', '#f59e0b',
  'Arctic', '#22d3ee',
  'Endorheic', '#f43f5e',
  '#38bdf8',
];

function buildFilter(basin: string, maxRank: number): FilterSpecification {
  const rankCond: FilterSpecification = ['<=', ['coalesce', ['get', 's'], 8], maxRank];
  if (basin === 'all') return rankCond;
  return ['all', rankCond, ['==', ['get', 'b'], basin]];
}

function coreOpacityExpr(spotlightEndorheic: boolean): DataDrivenPropertyValueSpecification<number> {
  if (spotlightEndorheic) {
    return ['case', ['==', ['get', 'b'], 'Endorheic'], 0.98, 0.14];
  }
  return ['interpolate', ['linear'], ['coalesce', ['get', 's'], 7], 1, 0.95, 5, 0.85, 10, 0.65];
}

function glowOpacityExpr(spotlightEndorheic: boolean): DataDrivenPropertyValueSpecification<number> {
  if (spotlightEndorheic) {
    return ['case', ['==', ['get', 'b'], 'Endorheic'], 0.55, 0.04];
  }
  return ['interpolate', ['linear'], ['coalesce', ['get', 's'], 7], 1, 0.34, 5, 0.24, 10, 0.14];
}

function coreWidthExpr(spotlightEndorheic: boolean): ExpressionSpecification {
  const baseScale: ExpressionSpecification = [
    'interpolate',
    ['linear'],
    ['coalesce', ['get', 'w'], 0.2],
    0.15, 0.75,
    0.4, 1.35,
    1.0, 2.3,
    2.0, 3.4,
  ];
  const boosted: ExpressionSpecification = spotlightEndorheic
    ? ['case', ['==', ['get', 'b'], 'Endorheic'], ['*', baseScale, 1.45], ['*', baseScale, 0.7]]
    : baseScale;
  return ['interpolate', ['linear'], ['zoom'], 1.5, ['*', boosted, 0.7], 5, boosted, 9, ['*', boosted, 1.6]];
}

function glowWidthExpr(spotlightEndorheic: boolean): ExpressionSpecification {
  const baseScale: ExpressionSpecification = [
    'interpolate',
    ['linear'],
    ['coalesce', ['get', 'w'], 0.2],
    0.15, 2.8,
    0.4, 4.6,
    1.0, 7.2,
    2.0, 10.5,
  ];
  const boosted: ExpressionSpecification = spotlightEndorheic
    ? ['case', ['==', ['get', 'b'], 'Endorheic'], ['*', baseScale, 1.7], ['*', baseScale, 0.6]]
    : baseScale;
  return ['interpolate', ['linear'], ['zoom'], 1.5, ['*', boosted, 0.7], 5, boosted, 9, ['*', boosted, 1.5]];
}

export default defineView({
  id: 'global-rivers',
  category: 'nature',
  order: 21,
  title: 'Global River Basins & Ocean Drainage',
  shortTitle: 'Global Rivers',
  badge: 'Hydrology',
  subtitle:
    'Luminous planetary hydrology tracing 4,200+ Strahler-tapered river reaches colored by their destination ocean — and closed endorheic basins that never reach the sea.',
  tags: ['rivers', 'hydrology', 'watersheds', 'endorheic', 'water', 'nature'],
  source: {
    label: 'Natural Earth 1:10m Rivers & Lake Centerlines (Scale Rank)',
    url: 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-rivers-lake-centerlines/',
  },
  stage: {
    basemap: 'dark-nolabels',
    projection: 'globe',
    terrain: false,
    camera: { center: [22, 20], zoom: 2.0, pitch: 8 },
  },
  controls: [
    {
      id: 'basin',
      type: 'select',
      label: 'Ocean Drainage Basin',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Basins' },
        { value: 'Atlantic', label: 'Atlantic Ocean (incl. Med & Baltic)' },
        { value: 'Pacific', label: 'Pacific Ocean' },
        { value: 'Indian', label: 'Indian Ocean' },
        { value: 'Arctic', label: 'Arctic Ocean & Hudson Bay' },
        { value: 'Endorheic', label: 'Endorheic / Inland Basins' },
      ],
    },
    {
      id: 'maxRank',
      type: 'range',
      label: 'River Detail Level (Max ScaleRank)',
      min: 1,
      max: 10,
      step: 1,
      defaultValue: 9,
      format: (v) => (v <= 3 ? `Rank ≤ ${v} (Mega-rivers)` : v <= 6 ? `Rank ≤ ${v} (Major basins)` : `Rank ≤ ${v} (Full web)`),
    },
    {
      id: 'highlightEndorheic',
      type: 'toggle',
      label: 'Spotlight Endorheic Basins',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Ocean Drainage Basin',
    stops: [
      { color: '#38bdf8', label: 'Atlantic' },
      { color: '#a855f7', label: 'Pacific' },
      { color: '#f59e0b', label: 'Indian' },
      { color: '#22d3ee', label: 'Arctic' },
      { color: '#f43f5e', label: 'Endorheic (Inland)' },
    ],
  },
  bookmarks: [
    {
      label: 'Amazon & Atlantic Basin',
      description: 'Earth’s largest river system draining the Andes into the equatorial Atlantic',
      camera: { center: [-60.5, -4.5], zoom: 3.9, pitch: 12 },
    },
    {
      label: 'Volga & Caspian Endorheic Basin',
      description: 'Europe’s longest river plus the Ural & Kura emptying into the landlocked Caspian Sea',
      camera: { center: [49.0, 48.5], zoom: 4.1, pitch: 14 },
    },
    {
      label: 'Siberian Arctic Rivers',
      description: 'Ob, Yenisey, and Lena carving vast northward corridors into the Arctic Ocean',
      camera: { center: [96.0, 62.0], zoom: 3.1, pitch: 16 },
    },
    {
      label: 'Okavango & East African Rift',
      description: 'Kalahari inland delta alongside the Nile, Congo, and Zambezi continental divides',
      camera: { center: [26.5, -13.0], zoom: 3.8, pitch: 12 },
    },
    {
      label: 'Himalayan Headwaters',
      description: 'The Asian Water Tower splitting Indian, Pacific, and Tarim endorheic watersheds',
      camera: { center: [89.0, 32.0], zoom: 4.1, pitch: 18 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading global 10m river & watershed networks…');
    const data = await fetchCachedJson<FeatureCollection>(dataUrl('global-rivers.geojson'));

    map.addSource(SRC_ID, { type: 'geojson', data });

    const basin = String(controls.basin ?? 'all');
    const maxRank = Number(controls.maxRank ?? 9);
    const spotlight = Boolean(controls.highlightEndorheic);
    const filter = buildFilter(basin, maxRank);

    map.addLayer({
      id: GLOW_LAYER_ID,
      type: 'line',
      source: SRC_ID,
      filter,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': BASIN_COLOR_EXPR,
        'line-width': glowWidthExpr(spotlight),
        'line-opacity': glowOpacityExpr(spotlight),
        'line-blur': 3.5,
      },
    });

    map.addLayer({
      id: CORE_LAYER_ID,
      type: 'line',
      source: SRC_ID,
      filter,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': BASIN_COLOR_EXPR,
        'line-width': coreWidthExpr(spotlight),
        'line-opacity': coreOpacityExpr(spotlight),
      },
    });

    const endorheicCount = data.features.filter((f) => f.properties?.b === 'Endorheic').length;
    onStatus(
      `${data.features.length.toLocaleString()} river segments loaded (${endorheicCount.toLocaleString()} endorheic reaches)`
    );

    const handleClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const basinName = String(p.b ?? 'Unknown');
      const isEndorheic = basinName === 'Endorheic';
      onSelect({
        title: String(p.n ?? 'Unnamed River'),
        subtitle: isEndorheic ? 'Closed Inland Drainage Basin' : `${basinName} Ocean Watershed`,
        properties: {
          'Ocean Drainage Basin': isEndorheic ? 'Endorheic (Landlocked)' : `${basinName} Ocean`,
          'Scale Rank': `${p.s ?? '?'} / 10`,
          'Endorheic Status': isEndorheic ? 'Yes — does not reach an ocean' : 'No — exorheic ocean drainage',
          'Hydrology Type': p.k === 'Lake' ? 'Lake Centerline' : 'River Reach',
          'Stream Order Weight': String(p.w ?? '0.2'),
        },
        citation: 'Source: Natural Earth 1:10m Rivers & Lake Centerlines',
      });
    };

    const handleEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', CORE_LAYER_ID, handleClick);
    map.on('mouseenter', CORE_LAYER_ID, handleEnter);
    map.on('mouseleave', CORE_LAYER_ID, handleLeave);

    return {
      update(next) {
        const nextBasin = String(next.basin ?? 'all');
        const nextRank = Number(next.maxRank ?? 9);
        const nextSpotlight = Boolean(next.highlightEndorheic);
        const nextFilter = buildFilter(nextBasin, nextRank);

        if (map.getLayer(GLOW_LAYER_ID)) {
          map.setFilter(GLOW_LAYER_ID, nextFilter);
          map.setPaintProperty(GLOW_LAYER_ID, 'line-opacity', glowOpacityExpr(nextSpotlight));
          map.setPaintProperty(GLOW_LAYER_ID, 'line-width', glowWidthExpr(nextSpotlight));
        }
        if (map.getLayer(CORE_LAYER_ID)) {
          map.setFilter(CORE_LAYER_ID, nextFilter);
          map.setPaintProperty(CORE_LAYER_ID, 'line-opacity', coreOpacityExpr(nextSpotlight));
          map.setPaintProperty(CORE_LAYER_ID, 'line-width', coreWidthExpr(nextSpotlight));
        }
      },
      cleanup() {
        map.off('click', CORE_LAYER_ID, handleClick);
        map.off('mouseenter', CORE_LAYER_ID, handleEnter);
        map.off('mouseleave', CORE_LAYER_ID, handleLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [CORE_LAYER_ID, GLOW_LAYER_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
