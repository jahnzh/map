import { regionalLinks, scopeLabel, uniqueLinks } from '../../lib/atlas-evidence';
import type { FeatureCollection, Point } from 'geojson';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import { defineView, type ControlValues } from '../../lib/view-types';
import { camera, clearFood, clusters, groupSites, site, deepLink, focusId, load, matches, palette, practiceLinks, requestedFood, reset, slug, type Entry } from './atlas';
import { Panel } from './Panel';

// The public registry loads all views on page entry. Ordinary catalog changes
// must not import a URL filter left by a different atlas.
let initialFood = requestedFood(new URLSearchParams(typeof location === 'undefined' ? '' : location.search));
const pins = slug + '-rings';
const labels = slug + '-labels';
const world = { center: [31, 24] as [number, number], zoom: 1.96 };

// One ring per place, one equal sector per tradition. Nothing is jittered.
function ring(group: Entry[], selected: boolean, cluster: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(40, 40);
  const radius = group.length > 1 ? 28 : 18;
  function disk(r: number, fill: string) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }
  if (cluster) disk(radius + 8, '#d4e8ff');
  if (selected) disk(radius + 10, 'white');
  disk(radius + 4, '#101627');
  const step = Math.PI * 2 / group.length;
  group.forEach((entry, i) => {
    const start = step * i - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius, start, start + step);
    ctx.fillStyle = palette[entry.properties.substrate];
    ctx.fill();
  });
  disk(group.length > 1 ? 17 : 6, '#101627');
  if (group.length > 1) {
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'white';
    ctx.fillText(String(group.length), 0, 8, 30);
  }
  return ctx.getImageData(0, 0, 80, 80);
}

export default defineView({
  id: slug, order: 50, category: 'coffee',
  title: 'Fermentation Atlas', shortTitle: 'Fermentation Atlas', badge: 'Global inventory',
  subtitle: 'Explore named foods and dairy products. Pale rims group nearby places.',
  tags: ['food', 'fermented', 'cheese', 'kimchi', 'miso', 'sourdough', 'bread', 'drink', 'kefir'],
  source: { label: 'Fermentation Atlas · sources and licences', url: 'https://github.com/jahnzh/map/blob/main/pipelines/fermentation-atlas/README.md' },
  stage: { basemap: 'dark-minimal', projection: 'globe', camera: world, essentialFlights: false },
  controls: Object.entries(reset).map(([id, defaultValue]) => ({
    id, type: 'select', label: id, options: [], defaultValue,
  })),
  ControlPanel: Panel,
  legend: {
    title: 'Main substrate · share of records',
    stops: Object.entries(palette).map(([label, color]) => ({
      color, label: label === 'Plants' ? 'Other plants' : label === 'Other' ? 'Other or unspecified' : label,
    })),
  },
  bookmarks: [
    { label: 'Sorghum and teff', description: 'Compare kisra, lahoh and injera around the Horn of Africa.',
      camera: { center: [40, 12], zoom: 3.6 }, controls: { ...reset, process: 'Bread & batter' } },
    { label: 'A wheel of Europe', description: 'Follow the ripening traditions of European cheeses.',
      camera: { center: [6, 47], zoom: 4.4 }, controls: { ...reset, process: 'Cheese ripening' } },
    { label: 'A soybean journey', description: 'From Himalayan kinema to Japanese miso.',
      camera: { center: [109, 26], zoom: 2.7 }, controls: { ...reset, substrate: 'Beans' } },
    { label: 'Fish and rice', description: 'Explore island fish traditions from Shiga to Luzon.',
      camera: { center: [123, 23], zoom: 3.3 }, controls: { ...reset, substrate: 'Seafood' } },
    { label: 'Maize and maguey', description: 'Meet the drinks of central and southern Mexico.',
      camera: { center: [-99, 20], zoom: 4.8 }, controls: { ...reset, process: 'Brewing' } },
  ],

  async mount(map, controls, onSelect, onStatus, setControls) {
    const { features } = await load();
    const images = new Set<string>();
    let visible: Entry[] = [];
    let selected: Entry | undefined;
    let groups = groupSites([]);
    let level = -1;
    const style = map.getStyle();
    const font = style?.layers?.flatMap(layer => {
      if (layer.type !== 'symbol') return [];
      const stack = layer.layout?.['text-font'];
      return Array.isArray(stack) && stack.every(v => typeof v === 'string') ? [stack as string[]] : [];
    }).find(stack => !/italic/i.test(stack[0]));

    // Source updates are asynchronous. Retain the previous rings until the
    // renderer finishes replacing the old features after a filter change.
    let needed = new Set<string>();
    function retireImages() {
      for (const id of images) if (!needed.has(id)) {
        if (map.hasImage(id)) map.removeImage(id);
        images.delete(id);
      }
    }

    function draw() {
      level = Math.floor(map.getZoom());
      const data: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
      needed = new Set<string>();
      for (const { entries, expand } of clusters(groups, level, selected)) {
        const active = !!selected && entries.includes(selected);
        const group = entries.sort((a, b) => a.properties.substrate.localeCompare(b.properties.substrate));
        const counts = Object.keys(palette).map(k => group.filter(e => e.properties.substrate === k).length);
        const icon = [slug, ...counts, Number(active), Number(!!expand)].join('-');
        needed.add(icon);
        if (!images.has(icon)) {
          map.addImage(icon, ring(group, active, !!expand), { pixelRatio: 2 });
          images.add(icon);
        }
        const first = group[0];
        const label = expand ? '' : active ? selected!.properties.foodName :
          group.length > 1 ? first.properties.place : first.properties.foodName;
        data.features.push({ type: 'Feature', geometry: first.geometry!,
          properties: { id: site(first), label, icon, expand, active: Number(active) } });
      }
      return data;
    }

    function render(values: ControlValues) {
      visible = matches(features, values);
      selected = visible.find(f => f.id === values.selection);
      groups = groupSites(visible);
      onStatus(visible.length ? `${visible.length} record${visible.length === 1 ? '' : 's'} · ${groups.size} point${groups.size === 1 ? '' : 's'}` : 'No matches · clear a filter');
      const p = selected?.properties;
      const evidence = p?.asia ?? p?.west ?? p?.nondairy ?? p?.westAfrica ?? p?.africa ?? p?.latin ?? p?.oceania ?? p?.sea ?? p?.central ?? p?.maghreb;
      onSelect(p ? {
        title: p.foodName, subtitle: [p.localName, p.place].filter(Boolean).join(' · '),
        properties: {
          'Map point': selected?.geometry ? (p.displayPrecision ?? p.precision) + ' reference only' : 'No map point',
          ...(evidence ? { 'Evidence scope': scopeLabel(evidence), 'Source section': evidence.locator,
            'Regional evidence': evidence.description, 'Evidence limits': evidence.uncertainty } : {}),
          ...(evidence?.display ? { 'Regional reference': evidence.display.basis } : {}),
          'Record': p.kind + ' · ' + p.category,
          ...(selected?.geometry ? { 'At this point': groups.get(site(selected))!.length + ' matching · browse in panel' } : {}),
          'Food': p.ingredients, 'Process': p.process, 'Time': p.duration ?? 'Unknown',
          ...(p.producer ? { Maker: p.producer } : {}), 'Checked': p.verified,
        },
        citation: p.citation + ' · Adapted inventory. ' + p.context,
        url: p.sourceUrl,
        links: uniqueLinks([
          ...(p.extraUrl && p.extraLabel ? [{ label: p.extraLabel, url: p.extraUrl }] : []),
          ...(p.evidence ?? []).flatMap(e => [{ label: e.label, url: e.url },
            { label: 'Place · ' + e.place + ' · ' + e.verified, url: e.placeUrl },
            { label: 'Licence · ' + e.label, url: e.licence }]),
          ...(p.legacyUrl ? [{ label: 'Original place reference · ' + p.legacyPlace, url: p.legacyUrl }] : []),
          ...regionalLinks(evidence),
          ...(p.africaNotes ?? []).flatMap(regionalLinks),
          ...(p.westAfricaNotes ?? []).flatMap(regionalLinks),
          ...(p.maghrebNotes ?? []).flatMap(regionalLinks),
          ...(p.centralNotes ?? []).flatMap(regionalLinks),
          ...(p.seaNotes ?? []).flatMap(regionalLinks),
          ...(p.latinNotes ?? []).flatMap(regionalLinks),
          ...practiceLinks(p.nondairy),
          ...(p.coordinateUrl && !p.displayPrecision ? [{ label: 'Coordinates · ' + p.coordinateCredit + ' · ' + p.place, url: p.coordinateUrl }] : []),
          ...(p.licence ? [{ label: 'Data licence · ' + p.licence.split('/licenses/').pop(), url: p.licence }] : []),
        ]),
      } : null);
      return draw();
    }

    const focus = deepLink(features, initialFood);
    if (focus && !controls.food) {
      controls = { ...reset, food: focus.properties.foodId, selection: focus.properties.recordId };
      setControls(controls);
      const variants = matches(features, controls);
      const destination = camera(focus);
      if (destination) map.jumpTo({ ...destination, zoom: variants.length > 1 ? 2.6 : destination.zoom });
    }
    map.addSource(slug, { type: 'geojson', data: render(controls) });
    map.addLayer({
      id: pins, source: slug, type: 'symbol',
      layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 2, 0.78, 4, 1], 'symbol-sort-key': ['get', 'active'] },
    });
    if (font) map.addLayer({
      id: labels, source: slug, type: 'symbol',
      layout: { 'text-field': ['get', 'label'], 'text-font': font,
        'text-size': 12, 'text-radial-offset': 1.9,
        'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
        'symbol-sort-key': ['-', 1, ['get', 'active']] },
      paint: { 'text-color': '#fff4d7', 'text-halo-color': '#111727', 'text-halo-width': 2 },
    }, pins);

    function click(e: MapLayerMouseEvent) {
      // Icons have transparent margins. Pick the nearest centre when hit boxes overlap.
      let point: string | undefined;
      let expand = 0;
      let distance = Infinity;
      for (const f of e.features ?? []) {
        if (f.geometry.type !== 'Point') continue;
        const d = map.project(f.geometry.coordinates as [number, number]).dist(e.point);
        if (d < distance) {
          distance = d;
          point = f.properties?.id;
          expand = Number(f.properties?.expand);
        }
      }
      const group = groups.get(point ?? '');
      if (!group) return;
      if (expand) {
        map.easeTo({ center: camera(group[0])!.center, zoom: expand + 0.1 });
        return;
      }
      const next = group[(group.findIndex(f => f === selected) + 1) % group.length];
      setControls({ selection: next.properties.recordId });
    }
    const enter = () => { map.getCanvas().style.cursor = 'pointer'; };
    const leave = () => { map.getCanvas().style.cursor = ''; };
    const zoom = () => {
      if (Math.floor(map.getZoom()) !== level) (map.getSource(slug) as GeoJSONSource | undefined)?.setData(draw());
    };
    map.on('idle', retireImages);
    map.on('zoomend', zoom);
    map.on('click', pins, click);
    map.on('mouseenter', pins, enter);
    map.on('mouseleave', pins, leave);
    return {
      update(values) {
        if (!values.food) clearFood();
        (map.getSource(slug) as GeoJSONSource | undefined)?.setData(render(values));
      },
      cleanup() {
        if (new URLSearchParams(location.search).get('view') !== slug) {
          // Do not re-apply the entry ID on a later ordinary catalog return.
          initialFood = null;
          if (focus) clearFood(focusId(focus.properties));
        }
        map.off('idle', retireImages);
        map.off('zoomend', zoom);
        map.off('click', pins, click);
        map.off('mouseenter', pins, enter);
        map.off('mouseleave', pins, leave);
        leave();
        for (const id of [labels, pins]) if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(slug)) map.removeSource(slug);
        for (const id of images) if (map.hasImage(id)) map.removeImage(id);
      },
    };
  },
});
