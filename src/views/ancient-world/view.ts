import type { FeatureCollection } from 'geojson';
import type { ExpressionSpecification, FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'ancient-world-src';
const GLOW_ID = 'ancient-world-glow';
const DOT_ID = 'ancient-world-dots';

const ERA_LABELS: Record<string, string> = {
  A: 'Archaic (750–550 BCE)',
  C: 'Classical (550–330 BCE)',
  H: 'Hellenistic (330–30 BCE)',
  R: 'Roman (30 BCE–300 CE)',
  L: 'Late Antiquity (300–640 CE)',
};

function formatAncientYear(y: unknown): string {
  const n = Number(y);
  if (!Number.isFinite(n)) return '';
  if (n < 0) return `${Math.abs(Math.round(n))} BCE`;
  if (n === 0) return '1 BCE';
  return `${Math.round(n)} CE`;
}

function formatDateSpan(mn: unknown, mx: unknown): string {
  const a = formatAncientYear(mn);
  const b = formatAncientYear(mx);
  if (a && b) return `${a} – ${b}`;
  return a || b || 'Ancient period';
}

function expandEras(codeStr: string): string {
  const names: string[] = [];
  for (const ch of ['A', 'C', 'H', 'R', 'L']) {
    if (codeStr.includes(ch)) {
      names.push(ERA_LABELS[ch]);
    }
  }
  return names.length ? names.join(' · ') : 'Antiquity';
}

function buildFilter(era: string, placeType: string): FilterSpecification {
  const clauses: FilterSpecification[] = [];
  if (era !== 'all') {
    clauses.push(['in', era, ['coalesce', ['get', 'e'], '']]);
  }
  if (placeType !== 'all') {
    clauses.push(['==', ['get', 't'], placeType]);
  }
  if (clauses.length === 0) return ['has', 'n'];
  if (clauses.length === 1) return clauses[0];
  return ['all', ...clauses] as FilterSpecification;
}

export default defineView({
  id: 'ancient-world',
  category: 'society',
  order: 28,
  title: 'Ancient World Gazetteer (Pleiades)',
  shortTitle: 'Ancient World',
  badge: 'Pleiades',
  subtitle:
    'Over 10,800 archaeological settlements, sanctuaries, forts, ports, and monuments across the Mediterranean, Near East, and Roman Empire.',
  tags: ['history', 'archaeology', 'antiquity', 'rome', 'greece', 'pleiades'],
  source: {
    label: 'Pleiades Gazetteer of the Ancient World (CC-BY)',
    url: 'https://pleiades.stoa.org/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [22.0, 38.0], zoom: 3.7, pitch: 14 },
  },
  controls: [
    {
      id: 'era',
      type: 'select',
      label: 'Historical Era',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Eras (750 BCE – 640 CE)' },
        { value: 'A', label: 'Archaic (750–550 BCE)' },
        { value: 'C', label: 'Classical (550–330 BCE)' },
        { value: 'H', label: 'Hellenistic (330–30 BCE)' },
        { value: 'R', label: 'Roman (30 BCE–300 CE)' },
        { value: 'L', label: 'Late Antiquity (300–640 CE)' },
      ],
    },
    {
      id: 'placeType',
      type: 'select',
      label: 'Place Type',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Types' },
        { value: 'Settlement', label: 'Settlement' },
        { value: 'Sanctuary', label: 'Sanctuary' },
        { value: 'Fort', label: 'Fort' },
        { value: 'Port', label: 'Port' },
        { value: 'Monument', label: 'Monument' },
      ],
    },
  ],
  legend: {
    title: 'Ancient Place Type',
    stops: [
      { color: '#f59e0b', label: 'Settlement & Polis' },
      { color: '#a855f7', label: 'Sanctuary & Temple' },
      { color: '#ef4444', label: 'Fort & Limes' },
      { color: '#38bdf8', label: 'Ancient Port & Harbor' },
      { color: '#22c55e', label: 'Monument, Theatre & Road' },
      { color: '#94a3b8', label: 'Other Attested Site' },
    ],
  },
  bookmarks: [
    {
      label: 'Athens & Aegean World',
      description: 'Poleis, island sanctuaries, and harbors of Archaic & Classical Greece',
      camera: { center: [24.2, 38.0], zoom: 6.1, pitch: 18 },
    },
    {
      label: 'Rome & Italian Peninsula',
      description: 'Dense network of Roman roads, forums, villas, and Etruscan sanctuaries',
      camera: { center: [12.8, 41.8], zoom: 5.9, pitch: 18 },
    },
    {
      label: 'Alexandria & Nile Delta',
      description: 'Hellenistic ports, temples, and desert oases of Ptolemaic & Roman Egypt',
      camera: { center: [30.6, 30.6], zoom: 6.4, pitch: 16 },
    },
    {
      label: "Hadrian's Wall & Roman Britain",
      description: 'Northern frontier forts, camps, and Roman garrisons across Britannia',
      camera: { center: [-2.1, 54.5], zoom: 6.0, pitch: 18 },
    },
    {
      label: 'Persepolis & Silk Road West',
      description: 'Achaemenid, Seleucid, and Parthian cities stretching into Persia & Central Asia',
      camera: { center: [52.5, 31.8], zoom: 5.0, pitch: 14 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading Pleiades Ancient World gazetteer…');
    const data = await fetchCachedJson<FeatureCollection>(dataUrl('ancient-world.geojson'));
    map.addSource(SRC_ID, { type: 'geojson', data });

    const initialFilter = buildFilter(
      String(controls.era ?? 'all'),
      String(controls.placeType ?? 'all')
    );

    const colorExpr: ExpressionSpecification = [
      'match',
      ['get', 't'],
      'Settlement', '#f59e0b',
      'Sanctuary', '#a855f7',
      'Fort', '#ef4444',
      'Port', '#38bdf8',
      'Monument', '#22c55e',
      '#94a3b8',
    ];

    map.addLayer({
      id: GLOW_ID,
      type: 'circle',
      source: SRC_ID,
      filter: initialFilter,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 3.5, 6, 7.5, 11, 13],
        'circle-color': colorExpr,
        'circle-opacity': 0.16,
        'circle-blur': 0.8,
      },
    });

    map.addLayer({
      id: DOT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: initialFilter,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 1.8, 6, 3.8, 11, 6.8],
        'circle-color': colorExpr,
        'circle-opacity': 0.88,
        'circle-stroke-color': 'rgba(255,255,255,0.4)',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 0.3, 8, 1.0],
      },
    });

    const updateStatus = (era: string, placeType: string) => {
      const eraTxt = era === 'all' ? 'All eras' : (ERA_LABELS[era] ?? era);
      const typeTxt = placeType === 'all' ? 'all place types' : `${placeType}s`;
      onStatus(`${data.features.length.toLocaleString()} Pleiades sites · ${eraTxt} · ${typeTxt}`);
    };
    updateStatus(String(controls.era ?? 'all'), String(controls.placeType ?? 'all'));

    const onClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const pid = String(p.id ?? '');
      const span = formatDateSpan(p.mn, p.mx);
      const props: Record<string, string | number> = {
        'Place Type': String(p.t ?? 'Ancient Site'),
        'Date Span': span,
        'Time Periods': expandEras(String(p.e ?? '')),
      };
      if (p.d) {
        props.Description = String(p.d);
      }
      if (pid) {
        props['Pleiades ID'] = pid;
      }
      onSelect({
        title: String(p.n ?? 'Ancient Site'),
        subtitle: `${p.t ?? 'Site'} · ${span}`,
        properties: props,
        citation: 'Source: Pleiades Gazetteer of the Ancient World (CC-BY)',
        url: pid ? `https://pleiades.stoa.org/places/${pid}` : undefined,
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
        const era = String(next.era ?? 'all');
        const placeType = String(next.placeType ?? 'all');
        const f = buildFilter(era, placeType);
        if (map.getLayer(GLOW_ID)) map.setFilter(GLOW_ID, f);
        if (map.getLayer(DOT_ID)) map.setFilter(DOT_ID, f);
        updateStatus(era, placeType);
      },
      cleanup() {
        map.off('click', DOT_ID, onClick);
        map.off('mouseenter', DOT_ID, onEnter);
        map.off('mouseleave', DOT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [DOT_ID, GLOW_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
