import { regionalLinks, scopeLabel, uniqueLinks } from '../../lib/atlas-evidence';
import { Popup } from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import { defineView, type ControlValues, type SelectedFeature } from '../../lib/view-types';
import { home, checkLinks, loadAtlas, predicate, Panel, related, reset, slug, type Bread } from './panel';
import { displayName, markers, registrationLabel } from './index';

const dots = slug + '-dots';
const counts = slug + '-counts';
const halo = slug + '-focus';
const colors = { starter: '#5eead4', yeast: '#ffbd61', plain: '#fd96ab', other: '#bec7df', bakery: '#ffffff' };
const license = 'https://creativecommons.org/licenses/by-sa/4.0/';

function describe(r: Bread): SelectedFeature {
  const alternate = r.regional ? r.foodName : r.localName;
  const evidence = r.asia ?? r.west ?? r.breadWiki ?? r.north ?? r.italy ?? r.regional;
  const links = [
    ...(r.evidenceUrl ? [{ label: r.bakery + ' · bakery confirmation', url: r.evidenceUrl }] : []),
    ...(r.recipeUrl ? [{ label: 'Wikibooks · ' + r.recipe + ' formula', url: r.recipeUrl }] : []),
    ...(r.coordinateUrl && !r.displayPrecision ? [{ label: r.precision.includes('city') ? 'Natural Earth · city coordinates' : 'Map position', url: r.coordinateUrl }] : []),
    ...regionalLinks(r.nameNote),
    ...regionalLinks(r.asia ?? r.west ?? r.breadWiki),
    ...regionalLinks(r.north ?? r.italy ?? r.regional),
    ...(r.regional || r.italy || r.north?.id === r.id ? [] : [
      { label: r.licenseUrl && r.licenseUrl !== license ? 'Source terms' : 'Adapted · CC BY-SA 4.0', url: r.licenseUrl ?? license },
    ]),
    ...(r.supportUrl && r.supportTitle ? [{ label: r.supportTitle, url: r.supportUrl }] : []),
    ...(r.supportLicense ? [{ label: 'Additional source terms', url: r.supportLicense }] : []),
    ...(r.flatBreadReference ? [{ label: 'Additional evidence', url: r.flatBreadReference }] : []),
    ...(r.placeSource ? [{ label: 'Place evidence', url: r.placeSource }] : []),
    ...(r.nameSource ? [{ label: 'Name evidence', url: r.nameSource }] : []),
    ...related(r),
  ];
  return {
    title: displayName(r), subtitle: [alternate !== displayName(r) && alternate, r.bakery, r.city, r.country].filter(Boolean).join(' · '),
    properties: {
      ...(r.regional?.registration ? {
        Registration: registrationLabel(r.regional.registration), 'Reuse limits': r.regional.registration.notice,
      } : {}),
      ...(r.nameNote ? { 'Name in context': r.nameNote.description } : {}),
      ...(r.regional?.parentId ? { 'Parent bread': r.regional.parentId } : {}),
      ...(r.regional?.aliases.length ? { 'Local names': r.regional.aliases.join(' · ') } : {}),
      ...(r.documentedPlace ? { 'Documented place': r.documentedPlace } : {}),
      ...(r.north && r.north.id !== r.id ? { 'Additional evidence': r.north.description } : {}),
      ...((r.italy?.historical || r.regional?.historical) ? { Status: 'Historical bread · no current maker association' } : {}),
      ...(evidence?.associationOnly ? { Scope: 'Additional regional association' } : {}),
      ...(r.italy?.sense ? { Sense: r.italy.sense } : {}),
      ...(evidence?.scopedAliases?.length ? { 'Local names': evidence.scopedAliases.map(a => a.alias + ' · ' + a.scope).join(' / ') } : {}),
      Record: r.entry, Category: r.category, 'Name language': r.language === 'und' ? 'Unknown' : r.language,
      ...(evidence ? { 'Evidence scope': scopeLabel(evidence), 'Source section': evidence.locator,
        'Regional evidence': evidence.description, 'Evidence limits': evidence.uncertainty } : {}),
      ...(evidence?.display ? { 'Regional reference': evidence.display.basis } : {}),
      Location: r.coordinateUrl ? r.displayPrecision ?? r.precision : 'No map point', 'Grain / base': r.grain ?? 'Unknown', Leavening: r.leaven ?? 'Unknown',
      Heat: r.heat ?? 'Unknown', Technique: r.shape ?? 'Unknown',
      'Recipe only': r.hydration ? r.hydration + '% hydration' : 'Hydration unknown',
      Checked: r.checked,
    },
    citation: (r.regional?.registration ? 'Protected name · ' : 'Bread & method · ') + r.citation.split(' · https:')[0], url: r.sourceUrl, links: uniqueLinks(links),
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
  badge: 'Global inventory', tags: ['bread', 'injera', 'flatbrød', 'shoti', 'shokupan', 'sourdough', 'bakery'],
  subtitle: 'Choose a number to browse nearby breads. Country markers show associations. White rings mark bakery cities.',
  source: { label: 'Bread Atlas · sources and licences', url: 'https://github.com/jahnzh/map/blob/main/pipelines/bread-atlas/README.md' },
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
      { color: '#ac99ff', label: 'Group · select to browse' },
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
    let visible = data.features;
    let last: ControlValues | undefined;
    // Raster styles have no glyph server. Keep labels local and share by count.
    const images = new Set<string>();
    function numberIcon(n: number) {
      const id = slug + '-count-' + n;
      if (images.has(id)) return;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 48;
      const ctx = canvas.getContext('2d')!;
      ctx.font = 'bold 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#241642';
      ctx.fillText(String(n), 24, 25, 40);
      map.addImage(id, ctx.getImageData(0, 0, 48, 48), { pixelRatio: 2 });
      images.add(id);
    }
    const render = () => {
      if (!map.getSource(slug)) return;
      const features = markers(visible, map.getZoom(), String(last?.record ?? ''));
      for (const f of features) if (f.properties.size > 1) numberIcon(f.properties.size);
      (map.getSource(slug) as GeoJSONSource).setData({ type: 'FeatureCollection', features });
    };
    map.addSource(slug, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.on('zoomend', render);
    map.addLayer({
      id: dots, type: 'circle', source: slug,
      paint: {
        'circle-radius': ['case', ['>', ['get', 'size'], 1], 12, ['has', 'bakery'], 9, 6],
        'circle-color': ['case', ['>', ['get', 'size'], 1], '#ac99ff', ['match', ['get', 'leaven'], ['Starter', 'Fermented', 'Sourdough', 'sourdough', 'Sourdough and yeast', 'Fermented dough'], colors.starter,
          ['Yeast', 'Yeast preferment (option)'], colors.yeast, 'Unleavened', colors.plain, colors.other]],
        'circle-stroke-width': ['case', ['has', 'bakery'], 3, 1.5],
        'circle-stroke-color': ['case', ['has', 'bakery'], colors.bakery, '#2a1f1b'],
      },
    });
    map.addLayer({
      id: counts, type: 'symbol', source: slug, filter: ['>', ['get', 'size'], 1],
      layout: { 'icon-image': ['concat', slug + '-count-', ['to-string', ['get', 'size']]],
        'icon-allow-overlap': true, 'icon-ignore-placement': true },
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
    function annotate(id?: string, count = 1) {
      const feature = data.features.find(f => f.properties.id === id);
      if (!feature?.geometry) {
        label.remove();
        return;
      }
      const r = feature.properties;
      const content = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = count > 1 ? count + ' records · select group' : displayName(r);
      content.append(name, [r.bakery ?? r.city, r.grain, r.heat].filter(Boolean).join(' · '));
      label.setLngLat(feature.geometry.coordinates as [number, number]).setDOMContent(content);
      if (!label.isOpen()) label.addTo(map);
    }

    function update(values: ControlValues) {
      if (!map.getLayer(dots)) return;
      if (last?.food && !values.food) clearFood();
      const test = predicate(values);
      visible = data.features.filter(f => test(f.properties));
      const active = visible.find(f => f.properties.id === values.record);
      const previous = last;
      last = values;
      render();
      annotate(active?.properties.id);
      map.setFilter(halo, ['==', ['get', 'id'], active?.properties.id ?? '']);
      onStatus(visible.length + ' of ' + data.features.length + ' records · ' +
        visible.filter(f => f.properties.bakery).length + ' bakeries');
      onSelect(active ? describe(active.properties) : null);
      const target = active ?? (visible.length < data.features.length ? visible[0] : undefined);
      if (target?.geometry && (!previous || values.record !== previous.record || !active)) {
        map.easeTo({
          center: target.geometry.coordinates as [number, number], zoom: active ? 4.6 : 2.5,
          duration: previous ? 650 : 0, essential: false,
        });
      }
    }

    let mounted = true;
    void checkLinks().then(() => {
      const active = visible.find(f => f.properties.id === last?.record);
      if (mounted && active) onSelect(describe(active.properties));
    });

    const query = new URLSearchParams(location.search);
    const food = query.get('view') === slug && query.getAll('food').length === 1 && query.get('food');
    const match = data.features.find(f => f.properties.foodId === food || (!!food && (f.properties.alternateId === food || f.properties.asia?.foodId === food)));
    if (match && !controls.food) {
      const focus = { food: match.properties.foodId, record: match.properties.id };
      update({ ...controls, ...focus });
      setControls(focus);
    } else {
      if (!match) clearFood();
      update(controls);
    }
    function click(e: MapLayerMouseEvent) {
      const members = new Set<string>();
      for (const hit of e.features ?? []) {
        for (const id of String(hit.properties.members).split(',')) members.add(id);
      }
      if (members.size) setControls({
        record: [...members][0],
        group: members.size > 1 ? [...members].join(',') : last?.group ?? '',
      });
    }
    const enter = (e: MapLayerMouseEvent) => {
      map.getCanvas().style.cursor = 'pointer';
      annotate(e.features?.[0]?.properties.id, e.features?.[0]?.properties.size);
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
        mounted = false;
        map.off('zoomend', render);
        map.off('click', dots, click);
        map.off('mouseenter', dots, enter);
        map.off('mouseleave', dots, leave);
        map.getCanvas().style.cursor = '';
        label.remove();
        for (const id of [halo, counts, dots]) if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(slug)) map.removeSource(slug);
        for (const id of images) if (map.hasImage(id)) map.removeImage(id);
      },
    };
  },
});
