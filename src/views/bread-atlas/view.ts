import { Popup } from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import { defineView, type ControlValues, type SelectedFeature } from '../../lib/view-types';
import { home, loadAtlas, matches, Panel, related, reset, slug, type Bread } from './panel';

// The catalog changes only ?view=. A leftover ?food= from another view
// must not narrow this atlas when the visitor arrives through the catalog.
const entry = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const dots = slug + '-dots';
const halo = slug + '-focus';
const colors = { starter: '#5eead4', yeast: '#ffbd61', plain: '#fd96ab', other: '#bec7df', bakery: '#ffffff' };
const license = 'https://creativecommons.org/licenses/by-sa/4.0/';

function describe(r: Bread): SelectedFeature {
  const links = [
    ...(r.evidenceUrl ? [{ label: r.bakery + ' · bakery confirmation', url: r.evidenceUrl }] : []),
    ...(r.recipeUrl ? [{ label: 'Wikibooks · ' + r.recipe + ' formula', url: r.recipeUrl }] : []),
    { label: 'Natural Earth · city coordinates', url: r.coordinateUrl },
    { label: 'Adapted · CC BY-SA 4.0', url: license },
    ...related(r),
  ];
  return {
    title: r.foodName, subtitle: [r.localName, r.bakery, r.city, r.country].filter(Boolean).join(' · '),
    properties: {
      Location: r.precision, 'Grain / base': r.grain ?? 'Unknown', Leavening: r.leaven ?? 'Unknown',
      Heat: r.heat ?? 'Unknown', Technique: r.shape ?? 'Unknown',
      'Recipe only': r.hydration ? r.hydration + '% hydration' : 'Hydration unknown',
      Checked: r.checked,
    },
    citation: 'Bread & method · ' + r.citation.split(' · https:')[0], url: r.sourceUrl, links,
  };
}

function clearFood() {
  const url = new URL(location.href);
  if (url.searchParams.get('view') === slug && url.searchParams.has('food')) {
    url.searchParams.delete('food');
    history.replaceState(history.state, '', url);
  }
}

export default defineView({
  id: slug, order: 51, category: 'coffee', title: 'Bread Atlas', shortTitle: 'Bread Atlas',
  badge: '50 breads', tags: ['bread', 'injera', 'flatbrød', 'shoti', 'shokupan', 'sourdough', 'bakery'],
  subtitle: 'Follow the dough from griddle to oven. Dots represent regions. White rings mark bakeries at city scale.',
  source: { label: 'Wikipedia & Wikibooks contributors · CC BY-SA 4.0 · Natural Earth', url: license },
  stage: { basemap: 'dark-minimal', projection: 'globe', camera: home, essentialFlights: false },
  controls: Object.keys(reset).map(id => ({ type: 'select', id, label: id, options: [], defaultValue: '' })),
  ControlPanel: Panel,
  legend: {
    title: 'Leavening · one documented example',
    stops: [
      { color: colors.starter, label: 'Starter or fermented batter' },
      { color: colors.yeast, label: 'Yeast specified' },
      { color: colors.plain, label: 'Unleavened' },
      { color: colors.other, label: 'Other, variable or unknown' },
      { color: colors.bakery, label: 'White ring · bakery city' },
    ],
  },
  bookmarks: [
    { label: 'Spiral pour', description: 'Injera on a mitad', camera: { center: [38.698, 9.035], zoom: 4 }, controls: { ...reset, record: 'injera-eth' } },
    { label: 'Nordic griddles', description: 'Paper-thin flatbrød in Norway', camera: { center: [10.748, 59.919], zoom: 4 }, controls: { ...reset, record: 'flatbrod-nor' } },
    { label: 'On the oven wall', description: 'Shoti in Georgia', camera: { center: [44.789, 41.727], zoom: 6 }, controls: { ...reset, record: 'shoti-geo' } },
    { label: 'Across the pan', description: 'The shape of shokupan', camera: { center: [139.749, 35.687], zoom: 4 }, controls: { ...reset, record: 'shokupan-jpn' } },
    { label: 'Mother dough', description: 'Boudin in San Francisco', camera: { center: [-122.417, 37.769], zoom: 4 }, controls: { ...reset, record: 'sourdough-usa' } },
  ],
  async mount(map, controls, onSelect, onStatus, setControls) {
    const data = await loadAtlas();
    map.addSource(slug, { type: 'geojson', data });
    map.addLayer({
      id: dots, type: 'circle', source: slug,
      paint: {
        'circle-radius': ['case', ['has', 'bakery'], 9, 6],
        'circle-color': ['match', ['get', 'leaven'], ['Starter', 'Fermented'], colors.starter,
          'Yeast', colors.yeast, 'Unleavened', colors.plain, colors.other],
        'circle-stroke-width': ['case', ['has', 'bakery'], 3, 1.5],
        'circle-stroke-color': ['case', ['has', 'bakery'], colors.bakery, '#2a1f1b'],
      },
    });
    map.addLayer({
      id: halo, type: 'circle', source: slug, filter: ['==', ['get', 'id'], ''],
      paint: { 'circle-radius': 16, 'circle-color': '#ffc566', 'circle-opacity': 0.18,
        'circle-stroke-width': 2, 'circle-stroke-color': '#ffa629' },
    });

    const label = new Popup({
      closeButton: false, closeOnClick: false, focusAfterOpen: false, offset: 21,
      className: 'bread-label', maxWidth: '205px',
    });
    function annotate(id?: string) {
      const feature = data.features.find(f => f.properties.id === id);
      if (!feature) {
        label.remove();
        return;
      }
      const r = feature.properties;
      const content = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = r.foodName;
      content.append(name, [r.bakery ?? r.city, r.grain, r.heat].filter(Boolean).join(' · '));
      label.setLngLat(feature.geometry.coordinates as [number, number]).setDOMContent(content);
      if (!label.isOpen()) label.addTo(map);
    }

    let last: ControlValues | undefined;
    function update(values: ControlValues) {
      if (!map.getLayer(dots)) return;
      if (last?.food && !values.food) clearFood();
      const visible = data.features.filter(f => matches(f.properties, values));
      const active = visible.find(f => f.properties.id === values.record);
      if (!last || Object.keys(reset).some(k => k !== 'record' && last?.[k] !== values[k])) {
        (map.getSource(slug) as GeoJSONSource).setData({ ...data, features: visible });
      }
      annotate(active?.properties.id);
      map.setFilter(halo, ['==', ['get', 'id'], active?.properties.id ?? '']);
      onStatus(visible.length + ' of ' + data.features.length + ' records · ' +
        visible.filter(f => f.properties.bakery).length + ' bakeries');
      onSelect(active ? describe(active.properties) : null);
      const target = active ?? (visible.length < data.features.length ? visible[0] : undefined);
      if (target && (!last || values.record !== last.record || !active)) {
        map.easeTo({
          center: target.geometry.coordinates as [number, number], zoom: active ? 4.6 : 2.5,
          duration: last ? 650 : 0, essential: false,
        });
      }
      last = values;
    }

    const query = new URLSearchParams(location.search);
    const food = entry.get('view') === slug && query.get('view') === slug && query.get('food');
    const match = data.features.find(f => f.properties.foodId === food);
    if (match && !controls.food) {
      const focus = { food: match.properties.foodId, record: match.properties.id };
      update({ ...controls, ...focus });
      setControls(focus);
    } else {
      if (!match) clearFood();
      update(controls);
    }
    function click(e: MapLayerMouseEvent) {
      const id = e.features?.[0]?.properties.id;
      if (id) setControls({ record: id });
    }
    const enter = (e: MapLayerMouseEvent) => {
      map.getCanvas().style.cursor = 'pointer';
      annotate(e.features?.[0]?.properties.id);
    };
    const leave = () => {
      map.getCanvas().style.cursor = '';
      annotate(String(last?.record));
    };
    map.on('click', dots, click);
    map.on('mouseenter', dots, enter);
    map.on('mouseleave', dots, leave);
    return {
      update,
      cleanup() {
        map.off('click', dots, click);
        map.off('mouseenter', dots, enter);
        map.off('mouseleave', dots, leave);
        map.getCanvas().style.cursor = '';
        label.remove();
        for (const id of [halo, dots]) if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(slug)) map.removeSource(slug);
      },
    };
  },
});
