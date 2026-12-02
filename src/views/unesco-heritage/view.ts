import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'unesco-heritage-src';
const DANGER_PULSE_ID = 'unesco-danger-pulse';
const DANGER_RING_ID = 'unesco-danger-ring';
const DOT_ID = 'unesco-heritage-dots';

function buildSiteFilter(
  category: string,
  dangerOnly: boolean,
  maxYear: number
): FilterSpecification {
  const clauses: FilterSpecification[] = [['<=', ['get', 'y'], maxYear]];
  if (category !== 'all') {
    clauses.push(['==', ['get', 'c'], category]);
  }
  if (dangerOnly) {
    clauses.push(['==', ['get', 'd'], 1]);
  }
  return clauses.length === 1 ? clauses[0] : (['all', ...clauses] as FilterSpecification);
}

function buildDangerFilter(category: string, maxYear: number): FilterSpecification {
  const clauses: FilterSpecification[] = [
    ['==', ['get', 'd'], 1],
    ['<=', ['get', 'y'], maxYear],
  ];
  if (category !== 'all') {
    clauses.push(['==', ['get', 'c'], category]);
  }
  return ['all', ...clauses] as FilterSpecification;
}

export default defineView({
  id: 'unesco-heritage',
  category: 'society',
  order: 29,
  title: 'UNESCO World Heritage Sites',
  shortTitle: 'UNESCO Heritage',
  badge: 'UNESCO',
  subtitle:
    'All 1,270+ Cultural, Natural, and Mixed World Heritage Sites inscribed since 1978, highlighting threatened Sites in Danger.',
  tags: ['unesco', 'heritage', 'culture', 'nature', 'history', 'conservation'],
  source: {
    label: 'UNESCO World Heritage Centre Official List',
    url: 'https://whc.unesco.org/en/list/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [16.0, 32.0], zoom: 2.3, pitch: 10 },
  },
  controls: [
    {
      id: 'category',
      type: 'select',
      label: 'Heritage Category',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Sites' },
        { value: 'Cultural', label: 'Cultural' },
        { value: 'Natural', label: 'Natural' },
        { value: 'Mixed', label: 'Mixed' },
      ],
    },
    {
      id: 'dangerOnly',
      type: 'toggle',
      label: 'Sites in Danger Only',
      defaultValue: false,
    },
    {
      id: 'maxYear',
      type: 'range',
      label: 'Inscribed Through Year',
      min: 1978,
      max: 2026,
      step: 1,
      defaultValue: 2026,
      format: (v) => String(Math.round(v)),
    },
  ],
  legend: {
    title: 'World Heritage Classification',
    stops: [
      { color: '#f59e0b', label: 'Cultural Heritage' },
      { color: '#22c55e', label: 'Natural Heritage' },
      { color: '#38bdf8', label: 'Mixed (Cultural & Natural)' },
      { color: '#f43f5e', label: 'Pulsing Ring — Site in Danger' },
    ],
  },
  bookmarks: [
    {
      label: 'Italy & Mediterranean Core',
      description: 'Highest global concentration of Cultural World Heritage sites',
      camera: { center: [13.5, 42.0], zoom: 5.0, pitch: 16 },
    },
    {
      label: 'Silk Road & Central Asia',
      description: 'Samarkand, Bukhara, Chang’an–Tianshan corridor, and mountain reserves',
      camera: { center: [66.5, 40.0], zoom: 4.3, pitch: 12 },
    },
    {
      label: 'Sites in Danger (Middle East)',
      description: 'Ancient cities and archaeological heritage currently on the Danger List',
      camera: { center: [38.5, 32.5], zoom: 4.8, pitch: 14 },
    },
    {
      label: 'Andean & Mesoamerican Heritage',
      description: 'Machu Picchu, Galápagos, Qhapaq Ñan, Tikal, and Teotihuacan',
      camera: { center: [-78.0, -4.0], zoom: 3.4, pitch: 12 },
    },
    {
      label: 'Nordic Fjords & Heritage',
      description: 'Bryggen Wharf in Bergen, Geirangerfjord, and Nærøyfjord in western Norway',
      camera: { center: [6.7, 61.3], zoom: 6.3, pitch: 20 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading UNESCO World Heritage List…');
    const data = await fetchCachedJson<FeatureCollection>(dataUrl('unesco-heritage.geojson'));
    map.addSource(SRC_ID, { type: 'geojson', data });

    const initCat = String(controls.category ?? 'all');
    const initDanger = Boolean(controls.dangerOnly);
    const initYear = Number(controls.maxYear ?? 2026);

    const dangerFilter = buildDangerFilter(initCat, initYear);
    const siteFilter = buildSiteFilter(initCat, initDanger, initYear);

    // Animated pulsing crimson halo for Sites in Danger
    map.addLayer({
      id: DANGER_PULSE_ID,
      type: 'circle',
      source: SRC_ID,
      filter: dangerFilter,
      paint: {
        'circle-radius': 12,
        'circle-color': 'rgba(244, 63, 94, 0.14)',
        'circle-stroke-color': '#f43f5e',
        'circle-stroke-width': 2.2,
        'circle-stroke-opacity': 0.85,
      },
    });

    // Steady inner crimson ring on Sites in Danger
    map.addLayer({
      id: DANGER_RING_ID,
      type: 'circle',
      source: SRC_ID,
      filter: dangerFilter,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 5.5, 6, 8.5, 11, 12],
        'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': '#ef4444',
        'circle-stroke-width': 1.8,
        'circle-stroke-opacity': 0.95,
      },
    });

    map.addLayer({
      id: DOT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: siteFilter,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3.0, 5, 5.2, 10, 8.2],
        'circle-color': [
          'match',
          ['get', 'c'],
          'Cultural', '#f59e0b',
          'Natural', '#22c55e',
          'Mixed', '#38bdf8',
          '#f59e0b',
        ],
        'circle-opacity': 0.9,
        'circle-stroke-color': [
          'case',
          ['==', ['get', 'd'], 1],
          '#fecdd3',
          'rgba(255,255,255,0.55)',
        ],
        'circle-stroke-width': ['case', ['==', ['get', 'd'], 1], 1.5, 0.8],
      },
    });

    const totalDanger = data.features.filter((f) => f.properties?.d === 1).length;
    const updateStatus = (cat: string, dangerOnly: boolean, maxYear: number) => {
      const visible = data.features.filter((f) => {
        const p = f.properties ?? {};
        if (Number(p.y ?? 9999) > maxYear) return false;
        if (cat !== 'all' && p.c !== cat) return false;
        if (dangerOnly && p.d !== 1) return false;
        return true;
      }).length;
      const scope = dangerOnly ? 'in danger' : cat === 'all' ? 'total' : cat.toLowerCase();
      onStatus(
        `${visible.toLocaleString()} UNESCO sites (${scope}, ≤ ${maxYear}) · ${totalDanger} globally in danger`
      );
    };
    updateStatus(initCat, initDanger, initYear);

    // Smooth 2.2s pulse loop for Sites in Danger
    let rafId = 0;
    let alive = true;
    const startTs = performance.now();
    const animatePulse = (now: number) => {
      if (!alive) return;
      const phase = ((now - startTs) % 2200) / 2200; // 0..1
      const radius = 7 + phase * 15;
      const strokeOpacity = Math.max(0, (1 - phase) * 0.9);
      const fillOpacity = Math.max(0, (1 - phase) * 0.22);
      if (map.getLayer(DANGER_PULSE_ID)) {
        map.setPaintProperty(DANGER_PULSE_ID, 'circle-radius', radius);
        map.setPaintProperty(DANGER_PULSE_ID, 'circle-stroke-opacity', strokeOpacity);
        map.setPaintProperty(DANGER_PULSE_ID, 'circle-opacity', fillOpacity);
      }
      rafId = requestAnimationFrame(animatePulse);
    };
    rafId = requestAnimationFrame(animatePulse);

    const onClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const isDanger = Number(p.d) === 1;
      const props: Record<string, string | number> = {
        Category: String(p.c ?? 'Cultural'),
        'Country / States': String(p.co || 'Unknown'),
        Region: String(p.r || 'Unknown'),
        'Year Inscribed': Number(p.y ?? 0),
        Status: isDanger ? 'In Danger (Threatened)' : 'Inscribed World Heritage',
      };
      if (p.desc) {
        props.Description = String(p.desc);
      }
      onSelect({
        title: String(p.n ?? 'UNESCO World Heritage Site'),
        subtitle: `${p.c ?? 'Cultural'} · Inscribed ${p.y ?? ''}${isDanger ? ' · IN DANGER' : ''}`,
        properties: props,
        citation: 'Source: UNESCO World Heritage Centre',
        url: p.u ? String(p.u) : undefined,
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
        const cat = String(next.category ?? 'all');
        const dangerOnly = Boolean(next.dangerOnly);
        const maxYear = Number(next.maxYear ?? 2026);
        if (map.getLayer(DOT_ID)) {
          map.setFilter(DOT_ID, buildSiteFilter(cat, dangerOnly, maxYear));
        }
        const df = buildDangerFilter(cat, maxYear);
        if (map.getLayer(DANGER_RING_ID)) map.setFilter(DANGER_RING_ID, df);
        if (map.getLayer(DANGER_PULSE_ID)) map.setFilter(DANGER_PULSE_ID, df);
        updateStatus(cat, dangerOnly, maxYear);
      },
      cleanup() {
        alive = false;
        if (rafId) cancelAnimationFrame(rafId);
        map.off('click', DOT_ID, onClick);
        map.off('mouseenter', DOT_ID, onEnter);
        map.off('mouseleave', DOT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [DOT_ID, DANGER_RING_ID, DANGER_PULSE_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
