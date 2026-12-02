import { defineView } from '../../lib/view-types';

const SRC_ID = 'gbif-density-src';
const LAYER_ID = 'gbif-density-layer';

const TAXA: { value: string; label: string; taxonKey?: string }[] = [
  { value: 'all', label: 'All Life on Earth (2.8B+ Records)' },
  { value: 'birds', label: 'Birds (Aves)', taxonKey: '212' },
  { value: 'whales', label: 'Whales & Dolphins (Cetacea)', taxonKey: '733' },
  { value: 'butterflies', label: 'Butterflies & Moths (Lepidoptera)', taxonKey: '797' },
  { value: 'fungi', label: 'Fungi & Mushrooms', taxonKey: '5' },
  { value: 'primates', label: 'Primates', taxonKey: '798' },
];

export default defineView({
  id: 'global-biodiversity',
  category: 'nature',
  order: 14,
  title: 'Global Biodiversity & Migration (GBIF)',
  shortTitle: 'Biodiversity (GBIF)',
  badge: '2.8B+ Obs',
  subtitle:
    'Live multi-scale occurrence density tiles from the Global Biodiversity Information Facility, filterable by taxon.',
  tags: ['biodiversity', 'wildlife', 'whales', 'birds', 'nature', 'gbif'],
  source: {
    label: 'GBIF — Global Biodiversity Information Facility',
    url: 'https://www.gbif.org/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [-45, 22], zoom: 2.1, pitch: 8 },
  },
  controls: [
    {
      id: 'taxon',
      type: 'select',
      label: 'Taxonomic Group',
      defaultValue: 'whales',
      options: TAXA.map((t) => ({ value: t.value, label: t.label })),
    },
    {
      id: 'style',
      type: 'select',
      label: 'Tile Render Style',
      defaultValue: 'purpleYellow.point',
      options: [
        { value: 'purpleYellow.point', label: 'Purple → Yellow Points' },
        { value: 'fire.point', label: 'Fire Thermal Points' },
        { value: 'purpleHeat.point', label: 'Purple Heatmap' },
        { value: 'green.point', label: 'Emerald Points' },
      ],
    },
    {
      id: 'opacity',
      type: 'range',
      label: 'Overlay Opacity',
      min: 0.25,
      max: 1.0,
      step: 0.05,
      defaultValue: 0.9,
      format: (v) => `${Math.round(v * 100)}%`,
    },
  ],
  legend: {
    title: 'Observation Density',
    gradient: 'linear-gradient(90deg, #4c1d95, #a855f7, #f59e0b, #fef08a)',
    stops: [
      { color: '#6d28d9', label: 'Sparse Sightings' },
      { color: '#f59e0b', label: 'Migration Corridors' },
      { color: '#fef08a', label: 'Biodiversity Hotspots' },
    ],
  },
  bookmarks: [
    {
      label: 'North Atlantic Whale Corridors',
      description: 'Marine mammal migration & feeding grounds across the Atlantic',
      camera: { center: [-42, 46], zoom: 3.3, pitch: 12 },
    },
    {
      label: 'Central America & Amazon',
      description: 'Try switching to Birds or Primates to inspect neotropical density',
      camera: { center: [-78, 4], zoom: 4.0, pitch: 12 },
    },
    {
      label: 'Pacific Coast & Alaska',
      description: 'Gray & humpback whale coastal migration highway',
      camera: { center: [-132, 46], zoom: 3.6, pitch: 15 },
    },
  ],
  mount(map, controls, _onSelect, onStatus) {
    let curKey = '';

    const applyLayer = (taxonVal: string, styleVal: string, opacity: number) => {
      const key = `${taxonVal}|${styleVal}`;
      if (key !== curKey) {
        curKey = key;
        const meta = TAXA.find((t) => t.value === taxonVal) ?? TAXA[0];
        const params = new URLSearchParams({
          srs: 'EPSG:3857',
          style: styleVal,
        });
        if (meta.taxonKey) params.set('taxonKey', meta.taxonKey);
        const tileUrl = `https://api.gbif.org/v2/map/occurrence/density/{z}/{x}/{y}@2x.png?${params.toString()}`;

        if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);

        map.addSource(SRC_ID, {
          type: 'raster',
          tiles: [tileUrl],
          tileSize: 256,
          maxzoom: 14,
          attribution: 'GBIF Occurrence Density',
        });
        map.addLayer({
          id: LAYER_ID,
          type: 'raster',
          source: SRC_ID,
          paint: { 'raster-opacity': opacity },
        });
        onStatus(`Streaming live GBIF density tiles: ${meta.label}`);
      } else if (map.getLayer(LAYER_ID)) {
        map.setPaintProperty(LAYER_ID, 'raster-opacity', opacity);
      }
    };

    applyLayer(
      String(controls.taxon ?? 'whales'),
      String(controls.style ?? 'purpleYellow.point'),
      Number(controls.opacity ?? 0.9)
    );

    return {
      update(next) {
        applyLayer(
          String(next.taxon ?? 'whales'),
          String(next.style ?? 'purpleYellow.point'),
          Number(next.opacity ?? 0.9)
        );
      },
      cleanup() {
        if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
