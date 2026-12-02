import type { FeatureCollection } from 'geojson';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const ERAS = [
  { value: 'bc1000', label: '1000 BCE — Early Antiquity' },
  { value: 'bc323', label: '323 BCE — Alexander’s Empire' },
  { value: 'bc1', label: '1 BCE — Rome & Han Dynasty' },
  { value: '600', label: '600 CE — Byzantium, Tang & Sasanian' },
  { value: '1279', label: '1279 CE — Peak of Mongol Empire' },
  { value: '1500', label: '1500 CE — Age of Exploration' },
  { value: '1815', label: '1815 CE — Post-Napoleonic Congress' },
  { value: '1914', label: '1914 CE — Eve of World War I' },
  { value: '1938', label: '1938 CE — Interwar Borders' },
  { value: '1994', label: '1994 CE — Post-Cold War World' },
];

const ERA_PALETTE = [
  '#38bdf8', '#f59e0b', '#a855f7', '#34d399', '#fb7185', '#60a5fa',
  '#facc15', '#c084fc', '#2dd4bf', '#f97316', '#818cf8', '#4ade80',
];

const SRC_ID = 'historical-borders-src';
const FILL_ID = 'historical-borders-fill';
const LINE_ID = 'historical-borders-line';

export default defineView({
  id: 'historical-borders',
  category: 'society',
  order: 12,
  title: 'Historical World Borders & Empires',
  shortTitle: 'Historical Empires',
  badge: '10 Eras',
  subtitle:
    'Scrub across 3,000 years of shifting empires, kingdoms, and sovereign states on the 3D globe.',
  tags: ['history', 'empires', 'borders', 'geopolitics', 'time-series'],
  source: {
    label: 'Historical Basemaps Project (aourednik)',
    url: 'https://github.com/aourednik/historical-basemaps',
  },
  stage: {
    basemap: 'dark-nolabels',
    projection: 'globe',
    terrain: false,
    camera: { center: [42, 34], zoom: 2.3, pitch: 10 },
  },
  controls: [
    {
      id: 'era',
      type: 'select',
      label: 'Historical Era',
      defaultValue: '1279',
      options: ERAS,
    },
    {
      id: 'opacity',
      type: 'range',
      label: 'Territory Fill Opacity',
      min: 0.15,
      max: 0.85,
      step: 0.05,
      defaultValue: 0.55,
      format: (v) => `${Math.round(v * 100)}%`,
    },
  ],
  legend: {
    title: 'Historical Territories',
    stops: [
      { color: '#38bdf8', label: 'Distinct Sovereign Polities / Empires' },
      { color: '#f59e0b', label: 'Click any polygon to identify empire' },
    ],
  },
  bookmarks: [
    {
      label: 'Mediterranean & Silk Road',
      description: 'Watch Rome, Persia, Byzantium, Caliphates & Ottomans rise and shift',
      camera: { center: [36, 36], zoom: 3.4, pitch: 12 },
    },
    {
      label: 'Eurasian Steppe & China',
      description: 'Try 1279 CE to see the full contiguous Mongol Empire',
      camera: { center: [92, 42], zoom: 2.8, pitch: 12 },
    },
    {
      label: 'Europe Across Centuries',
      description: 'Compare 1815, 1914, 1938 and 1994 border shifts',
      camera: { center: [14, 50], zoom: 3.8, pitch: 12 },
    },
    {
      label: 'Americas (1500 vs 1815)',
      description: 'Pre-colonial civilizations vs. post-independence borders',
      camera: { center: [-78, 12], zoom: 2.5, pitch: 10 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    let activeEra = String(controls.era ?? '1279');

    const loadEra = async (era: string) => {
      const meta = ERAS.find((e) => e.value === era);
      onStatus(`Loading ${meta?.label ?? era}…`);
      const data = await fetchCachedJson<FeatureCollection>(dataUrl(`history/${era}.geojson`));
      const src = map.getSource(SRC_ID) as GeoJSONSource | undefined;
      if (src) {
        src.setData(data);
      } else {
        map.addSource(SRC_ID, { type: 'geojson', data });
      }
      onStatus(`${meta?.label ?? era} · ${data.features.length} historical territories`);
    };

    await loadEra(activeEra);

    map.addLayer({
      id: FILL_ID,
      type: 'fill',
      source: SRC_ID,
      paint: {
        'fill-color': [
          'match',
          ['get', 'c'],
          0, ERA_PALETTE[0],
          1, ERA_PALETTE[1],
          2, ERA_PALETTE[2],
          3, ERA_PALETTE[3],
          4, ERA_PALETTE[4],
          5, ERA_PALETTE[5],
          6, ERA_PALETTE[6],
          7, ERA_PALETTE[7],
          8, ERA_PALETTE[8],
          9, ERA_PALETTE[9],
          10, ERA_PALETTE[10],
          ERA_PALETTE[11],
        ],
        'fill-opacity': Number(controls.opacity ?? 0.55),
      },
    });

    map.addLayer({
      id: LINE_ID,
      type: 'line',
      source: SRC_ID,
      paint: {
        'line-color': 'rgba(255,255,255,0.55)',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 6, 1.5],
      },
    });

    const onClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const meta = ERAS.find((er) => er.value === activeEra);
      onSelect({
        title: String(p.n ?? 'Historical Territory'),
        subtitle: meta?.label ?? activeEra,
        properties: {
          Era: meta?.label ?? activeEra,
          Polity: String(p.n ?? 'Unknown'),
        },
        citation: 'Source: Historical Basemaps (aourednik)',
      });
    };
    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', FILL_ID, onClick);
    map.on('mouseenter', FILL_ID, onEnter);
    map.on('mouseleave', FILL_ID, onLeave);

    return {
      update(next) {
        const nextEra = String(next.era ?? '1279');
        if (nextEra !== activeEra) {
          activeEra = nextEra;
          void loadEra(nextEra);
        }
        if (map.getLayer(FILL_ID)) {
          map.setPaintProperty(FILL_ID, 'fill-opacity', Number(next.opacity ?? 0.55));
        }
      },
      cleanup() {
        map.off('click', FILL_ID, onClick);
        map.off('mouseenter', FILL_ID, onEnter);
        map.off('mouseleave', FILL_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [LINE_ID, FILL_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
