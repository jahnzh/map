import { Popup, type GeoJSONSource, type MapMouseEvent } from 'maplibre-gl';
import { defineView, type ControlValues } from '../../lib/view-types';
import { center, colors, count, defaults, overview, load, matches, related, roles, slug, type Entry } from './atlas';
import { Explorer } from './Explorer';

const dots = slug + '-dots';
const ring = slug + '-ring';
const glow = slug + '-glow';


export default defineView({
  id: slug, order: 52, category: 'coffee',
  title: 'The Microbial World of Food', shortTitle: 'Food microbes', badge: '20 papers',
  subtitle: 'Trace a yeast, mold or bacterium across foods. Tap a country to read the evidence.',
  tags: ['fermentation', 'microbiology', 'kimchi', 'sourdough', 'yeast', 'miso', 'bread', 'dairy'],
  source: { label: 'Open food science papers · CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  stage: { basemap: 'dark-minimal', projection: 'globe', camera: overview, essentialFlights: false },
  ControlPanel: Explorer,
  controls: Object.keys(defaults).map(id => ({ id, label: id, type: 'select', defaultValue: '', options: [] })),
  legend: {
    title: 'Country labels · matching evidence',
    stops: Object.entries({ ...roles, Mixed: 'Multiple evidence types' })
      .map(([key, label]) => ({ color: colors[key as keyof typeof colors], label })),
  },
  bookmarks: [
    { label: 'A yeast across continents', description: 'Compare wheat, kapok seeds and cacao.',
      controls: { ...defaults, organism: 'Saccharomyces cerevisiae', record: 'kantong' },
      camera: { center: [0, 15], zoom: 1.5 } },
    { label: 'Two views of injera', description: 'A Wolaita sample and a review of dough yeasts.',
      controls: { ...defaults, food: 'injera', record: 'wolaita' },
      camera: { center: [39, 8], zoom: 3.2 } },
    { label: 'Kimchi at home and abroad', description: 'From a Korean household to commercial products.',
      controls: { ...defaults, food: 'kimchi', record: 'kimchi-home' },
      camera: { center: [120, 36], zoom: 2.7 } },
    { label: 'The tempeh archive', description: 'Revisit Indonesian specimens from 1962 and 1996.',
      controls: { ...defaults, food: 'tempeh', record: 'malang' },
      camera: { center: [105, 0], zoom: 3 } },
    { label: 'Black tea in New Zealand', description: 'A retail starter and a research batch.',
      controls: { ...defaults, food: 'kombucha', record: 'black-tea' },
      camera: { center: [173, -40], zoom: 3.2 } },
  ],
  async mount(map, initial, onSelect, onStatus, setControls) {
    const { features } = await load();
    const url = new URL(location.href);
    const requested = url.searchParams.get('food');
    let values = initial;
    if (requested && !initial.record && !initial.food && !initial.organism) {
      const target = features.find(f => f.properties.foodId === requested);
      if (target) {
        values = { ...defaults, food: requested, record: target.properties.id };
        setControls(values);
        map.jumpTo({ center: center(target), zoom: 3 });
      }
    }
    map.addSource(slug, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: glow, source: slug, type: 'circle', paint: {
      'circle-radius': 19, 'circle-color': ['get', 'color'], 'circle-opacity': 0.23, 'circle-blur': 0.45,
    } });
    map.addLayer({ id: dots, source: slug, type: 'circle', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 4, 3, 8, 6, 11],
      'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#102236',
    } });
    map.addLayer({ id: ring, source: slug, type: 'circle', filter: ['==', ['get', 'selected'], true], paint: {
      'circle-radius': 15, 'circle-opacity': 0, 'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 2,
    } });

    const label = new Popup({
      closeButton: false, closeOnClick: false, focusAfterOpen: false, offset: 21,
      className: 'micro-label', maxWidth: '220px',
    });
    let groups = new Map<string, Entry[]>();
    function render(next: ControlValues) {
      values = next;
      const currentUrl = new URL(location.href);
      if (currentUrl.searchParams.get('view') === slug) {
        if (next.food) currentUrl.searchParams.set('food', String(next.food));
        else currentUrl.searchParams.delete('food');
        if (currentUrl.href !== location.href) history.replaceState(history.state, '', currentUrl);
      }
      const filtered = matches(features, next);
      groups = new Map();
      for (const entry of filtered) {
        const country = entry.properties.country;
        if (!groups.has(country)) groups.set(country, []);
        groups.get(country)!.push(entry);
      }
      const entry = filtered.find(f => f.properties.id === next.record);
      const selected = entry?.properties;
      label.remove();
      if (entry && selected) {
        const local = groups.get(selected.country)!;
        const position = local.length > 1 ? ' · ' + (local.indexOf(entry) + 1) + '/' + local.length : '';
        label.setLngLat(center(entry)).setText(selected.foodName + ' · ' + selected.kind + position).addTo(map);
      }
      map.getSource<GeoJSONSource>(slug)?.setData({
        type: 'FeatureCollection',
        features: [...groups].map(([country, entries]) => {
          const kinds = new Set(entries.map(f => f.properties.kind));
          const color = colors[kinds.size > 1 ? 'Mixed' : entries[0].properties.kind];
          return { type: 'Feature', geometry: entries[0].geometry,
            properties: { country, color, selected: selected?.country === country } };
        }),
      });
      onStatus(count(filtered.length, 'record') + ' · ' + count(groups.size, 'country label'));
      onSelect(selected ? {
        title: selected.foodName, subtitle: selected.geography,
        properties: {
          Evidence: roles[selected.kind], Location: selected.country, Precision: selected.precision,
          Taxa: selected.organisms.map(t => t.name).join(', '), Finding: selected.finding,
          Reference: selected.locator, Checked: selected.verified,
        },
        citation: selected.citation, url: selected.sourceUrl, links: related(selected.foodId),
      } : null);
    }
    function hit(e: MapMouseEvent) {
      const { x, y } = e.point;
      const nearby = map.queryRenderedFeatures([[x-9,y-9],[x+9,y+9]], { layers: [dots] });
      let best: Entry[] | undefined;
      let distance = Infinity;
      for (const feature of nearby) {
        const group = groups.get(feature.properties.country);
        if (!group) continue;
        const d = map.project(center(group[0])).dist(e.point);
        if (d < distance) { best = group; distance = d; }
      }
      return best;
    }
    function click(e: MapMouseEvent) {
      const group = hit(e);
      if (!group) return;
      const index = group.findIndex(f => f.properties.id === values.record);
      const entry = group[(index + 1) % group.length];
      setControls({ record: entry.properties.id });
      if (entry.properties.id === values.record) render(values);
      map.easeTo({ center: center(entry), zoom: Math.max(map.getZoom(), 3), duration: 450 });
    }
    function hover(e: MapMouseEvent) {
      map.getCanvas().style.cursor = hit(e) ? 'pointer' : '';
    }
    map.on('click', click);
    map.on('mousemove', hover);
    render(values);
    return {
      update: render,
      cleanup() {
        label.remove();
        const leaving = new URL(location.href);
        if (leaving.searchParams.get('view') !== slug && leaving.searchParams.get('food') === values.food) {
          leaving.searchParams.delete('food');
          history.replaceState(history.state, '', leaving);
        }
        map.off('click', click);
        map.off('mousemove', hover);
        map.getCanvas().style.cursor = '';
        for (const layer of [ring, dots, glow]) if (map.getLayer(layer)) map.removeLayer(layer);
        if (map.getSource(slug)) map.removeSource(slug);
      },
    };
  },
});
