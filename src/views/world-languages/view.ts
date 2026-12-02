import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'glottolog-lang-src';
const DOT_ID = 'glottolog-lang-dots';

function buildFilter(macro: string, isolatesOnly: boolean): FilterSpecification {
  if (macro !== 'all' && isolatesOnly) {
    return ['all', ['==', ['get', 'm'], macro], ['==', ['get', 'f'], 'Isolate']];
  }
  if (macro !== 'all') return ['==', ['get', 'm'], macro];
  if (isolatesOnly) return ['==', ['get', 'f'], 'Isolate'];
  return ['has', 'n'];
}

export default defineView({
  id: 'world-languages',
  category: 'society',
  order: 13,
  title: 'World Languages & Families (Glottolog)',
  shortTitle: 'World Languages',
  badge: '8,300+ Langs',
  subtitle:
    'Global linguistic diversity mapped across 8,300+ documented languages, language families, and isolates.',
  tags: ['languages', 'linguistics', 'culture', 'glottolog'],
  source: {
    label: 'Glottolog CLDF Global Language Catalog',
    url: 'https://glottolog.org/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [135, -3], zoom: 2.3, pitch: 8 },
  },
  controls: [
    {
      id: 'macroarea',
      type: 'select',
      label: 'Linguistic Macroarea',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Macroareas (Global)' },
        { value: 'Africa', label: 'Africa' },
        { value: 'Eurasia', label: 'Eurasia' },
        { value: 'Papunesia', label: 'Papunesia (Pacific & New Guinea)' },
        { value: 'Australia', label: 'Australia' },
        { value: 'North America', label: 'North America' },
        { value: 'South America', label: 'South America' },
      ],
    },
    {
      id: 'isolatesOnly',
      type: 'toggle',
      label: 'Language Isolates Only (No Known Relatives)',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Linguistic Macroareas',
    stops: [
      { color: '#f59e0b', label: 'Africa' },
      { color: '#38bdf8', label: 'Eurasia' },
      { color: '#a855f7', label: 'Papunesia' },
      { color: '#34d399', label: 'South America' },
      { color: '#fb7185', label: 'North America' },
      { color: '#facc15', label: 'Australia' },
    ],
  },
  bookmarks: [
    {
      label: 'Papua New Guinea Hotspot',
      description: 'The most linguistically diverse region on Earth (~850+ languages)',
      camera: { center: [143.5, -5.8], zoom: 5.5, pitch: 18 },
    },
    {
      label: 'West & Central Africa Belt',
      description: 'Over 2,000 Niger-Congo, Afro-Asiatic & Nilo-Saharan languages',
      camera: { center: [10.0, 7.0], zoom: 4.5, pitch: 12 },
    },
    {
      label: 'Caucasus Mountains',
      description: 'Dense pocket of unrelated language families & mountain isolates',
      camera: { center: [44.5, 42.2], zoom: 6.4, pitch: 22 },
    },
    {
      label: 'Amazon Basin Diversity',
      description: 'Hundreds of indigenous families & rare isolates across Amazonia',
      camera: { center: [-67.0, -5.0], zoom: 4.5, pitch: 12 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading 8,300+ Glottolog world languages…');
    const data = await fetchCachedJson<FeatureCollection>(dataUrl('languages.geojson'));
    map.addSource(SRC_ID, { type: 'geojson', data });

    map.addLayer({
      id: DOT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: buildFilter(String(controls.macroarea ?? 'all'), Boolean(controls.isolatesOnly)),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 2.0, 5, 3.8, 10, 6.5],
        'circle-color': [
          'match',
          ['get', 'm'],
          'Africa', '#f59e0b',
          'Eurasia', '#38bdf8',
          'Papunesia', '#a855f7',
          'South America', '#34d399',
          'North America', '#fb7185',
          'Australia', '#facc15',
          '#94a3b8',
        ],
        'circle-opacity': 0.8,
        'circle-stroke-color': 'rgba(255,255,255,0.35)',
        'circle-stroke-width': 0.5,
      },
    });

    onStatus(`${data.features.length.toLocaleString()} world languages mapped`);

    const onClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: String(p.n ?? 'Language'),
        subtitle: `Family: ${p.f ?? 'Isolate'}`,
        properties: {
          Macroarea: String(p.m ?? 'Unknown'),
          Family: String(p.f ?? 'Isolate'),
          'ISO 639-3': String(p.iso || 'None'),
          Glottocode: String(p.id ?? ''),
        },
        citation: 'Source: Glottolog CLDF',
        url: p.id ? `https://glottolog.org/resource/languoid/id/${p.id}` : undefined,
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
        if (map.getLayer(DOT_ID)) {
          map.setFilter(
            DOT_ID,
            buildFilter(String(next.macroarea ?? 'all'), Boolean(next.isolatesOnly))
          );
        }
      },
      cleanup() {
        map.off('click', DOT_ID, onClick);
        map.off('mouseenter', DOT_ID, onEnter);
        map.off('mouseleave', DOT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        if (map.getLayer(DOT_ID)) map.removeLayer(DOT_ID);
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
