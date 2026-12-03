import type { Feature, FeatureCollection } from 'geojson';
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson, type ControlValues } from '../../lib/view-types';

// Data: pipelines/build_yarn_shops.py (shops and per-country counts). The country shapes are the
// ones the crop-origins view ships; this view only reads them.

const SRC_ID = 'yarn-shops-src';
const COUNTRY_SRC_ID = 'yarn-shops-country-src';
const COUNTRY_FILL_ID = 'yarn-shops-country-fill';
const COUNTRY_LINE_ID = 'yarn-shops-country-line';
const CLUSTER_ID = 'yarn-shops-clusters';
const CLUSTER_COUNT_ID = 'yarn-shops-cluster-count';
const POINT_ID = 'yarn-shops-points';
const LABEL_ID = 'yarn-shops-labels';

// ── Colours (shared by the legend and the paint expressions) ─────────────────

const YARN = '#fb923c'; // dedicated yarn shop
const CRAFT = '#38bdf8'; // craft or fabric shop that sells yarn
const CLUSTER = '#7c3aed';
const UNVERIFIED_OPACITY = 0.45;

/** Shops per million people: lower bound of each class and its colour. */
const RATE_STEPS: [number, string][] = [
  [0, '#46327e'],
  [1, '#365c8d'],
  [3, '#277f8e'],
  [6, '#1fa187'],
  [12, '#7ad151'],
  [24, '#fde725'],
];
const RATE_OPACITY = 0.5;

const fade = (color: string) => `color-mix(in srgb, ${color} ${UNVERIFIED_OPACITY * 100}%, transparent)`;

// ── Data shapes ──────────────────────────────────────────────────────────────

interface CountryRow {
  iso: string;
  name: string;
  shops: number;
  verified: number;
  yarn: number;
  m49?: number;
  pop?: number;
  perMillion?: number;
}

interface CountryFile {
  meta: { shops: number; verified: number; countries: number; minShopsForRate: number; populationYear: number };
  countries: CountryRow[];
}

const SOURCE_NAMES: Record<string, string> = {
  o: 'OpenStreetMap',
  v: 'Overture Maps',
  r: 'Enhetsregisteret (Brønnøysundregistrene)',
  h: 'added by hand from the shop’s own site',
};
const SOURCE_CREDITS: Record<string, string> = {
  o: '© OpenStreetMap contributors (ODbL)',
  v: 'Overture Maps Foundation (CDLA-Permissive-2.0; Foursquare rows Apache-2.0)',
  r: 'Contains data under the Norwegian licence for Open Government data (NLOD) distributed by Brønnøysundregistrene; placed with © Kartverket address data (CC BY 4.0)',
};
const OSM_TYPES: Record<string, string> = { n: 'node', w: 'way', r: 'relation' };

/** Decode one Punycode label (RFC 3492), so xn--nrkleriet-l8a reads as nørkleriet. */
function decodePunycode(label: string): string {
  const base = 36;
  const cut = label.lastIndexOf('-');
  const out = cut > 0 ? Array.from(label.slice(0, cut)) : [];
  let n = 128;
  let i = 0;
  let bias = 72;
  for (let pos = cut > 0 ? cut + 1 : 0; pos < label.length; ) {
    const oldI = i;
    for (let w = 1, k = base; ; k += base) {
      const c = label.charCodeAt(pos++);
      const digit = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : base;
      if (!(digit >= 0 && digit < base)) return label;
      i += digit * w;
      const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    const len = out.length + 1;
    let delta = oldI === 0 ? Math.floor((i - oldI) / 700) : (i - oldI) >> 1;
    delta += Math.floor(delta / len);
    let k = 0;
    for (; delta > 455; k += base) delta = Math.floor(delta / 35);
    bias = Math.floor(k + (36 * delta) / (delta + 38));
    n += Math.floor(i / len);
    i %= len;
    out.splice(i++, 0, String.fromCodePoint(n));
  }
  return out.join('');
}

/** A website as the inspector shows it: no scheme or www., the host in its own script. */
function readableSite(url: string): string {
  const bare = url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  const slash = bare.indexOf('/');
  const host = slash < 0 ? bare : bare.slice(0, slash);
  const label = host
    .split('.')
    .map((part) => (/^xn--/i.test(part) ? decodePunycode(part.slice(4).toLowerCase()) : part))
    .join('.');
  return label + (slash < 0 ? '' : bare.slice(slash));
}

function filterShops(raw: FeatureCollection, controls: ControlValues): FeatureCollection {
  const verifiedOnly = controls.show === 'verified';
  const kind = String(controls.kind ?? 'all');
  return {
    type: 'FeatureCollection',
    features: raw.features.filter((f) => {
      const p = f.properties ?? {};
      if (verifiedOnly && p.v !== 1) return false;
      if (kind === 'yarn' && p.k !== 'y') return false;
      if (kind === 'craft' && p.k !== 'c') return false;
      return true;
    }),
  };
}

/** The basemap's first label layer: the country fills go under it, so place names stay readable. */
function firstSymbolLayer(map: MapLibreMap): string | undefined {
  return map.getStyle()?.layers?.find((layer) => layer.type === 'symbol')?.id;
}

/**
 * The basemap's own upright label font, so its glyph server is sure to have it (the same lookup as in
 * the crop-origins view). Null when the style has no label layers: MapLibre's default font is then used.
 */
function basemapFont(map: MapLibreMap): string[] | null {
  const style = map.getStyle();
  if (!style?.glyphs) return null;
  let fallback: string[] | null = null;
  for (const layer of style.layers ?? []) {
    if (layer.type !== 'symbol') continue;
    const font: unknown = layer.layout?.['text-font'];
    if (!Array.isArray(font) || font.length === 0 || !font.every((f) => typeof f === 'string')) continue;
    const stack = font as string[];
    if (!/italic/i.test(stack[0])) return stack;
    fallback ??= stack;
  }
  return fallback;
}

/** True when the basemap's ground is light (Clean Light): shop labels then turn dark with a white halo. */
function hasLightGround(map: MapLibreMap): boolean {
  const background = map.getStyle()?.layers?.find((layer) => layer.type === 'background');
  const color = (background?.paint as Record<string, unknown> | undefined)?.['background-color'];
  if (typeof color !== 'string') return false;
  const hex = color.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  const rgb = color.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  const hsl = color.match(/^hsla?\(\s*[\d.]+[\s,]+[\d.]+%[\s,]+([\d.]+)%/i);
  if (hsl) return Number(hsl[1]) > 60;
  const parts = hex ? hex.slice(1).map((h) => parseInt(h, 16)) : rgb ? rgb.slice(1).map(Number) : null;
  return parts !== null && 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2] > 150;
}

function rateColor(rate: number): string {
  let color = RATE_STEPS[0][1];
  for (const [from, c] of RATE_STEPS) if (rate >= from) color = c;
  return color;
}

export default defineView({
  id: 'yarn-shops',
  category: 'coffee',
  order: 45,
  title: 'Yarn Shop Atlas',
  shortTitle: 'Yarn Shops',
  badge: 'OSM · Overture',
  subtitle:
    '6,037 yarn shops in 89 countries, merged from OpenStreetMap, Overture Maps and Norway’s business register; 3,345 have a website of their own that talks about yarn. The Nordic countries glow: Denmark and Iceland have 44 shops per million people and Norway 40, against 12 in Germany, 10 in the United Kingdom and 5 in the United States. Copenhagen has 39 within 15 km, about twice as many as London (19) or New York (20); Oslo has 27. Click a shop for its name, town and website.',
  tags: ['yarn', 'wool', 'knitting', 'crochet', 'shops', 'craft', 'nordic', 'norway', 'denmark', 'culture'],
  source: {
    label:
      '© OpenStreetMap contributors and Overture Maps Foundation (Places, release 2026-11-18.0), merged and checked against each shop’s own website; in Norway also Enhetsregisteret (Brønnøysundregistrene, NLOD) placed with © Kartverket addresses. Population: World Bank (CC BY 4.0). The merged file is offered under the Open Database License.',
    url: 'https://www.openstreetmap.org/copyright',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [8, 54], zoom: 3.4, pitch: 0 },
  },
  controls: [
    {
      id: 'show',
      type: 'select',
      label: 'Show',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All listed shops' },
        { value: 'verified', label: 'Website-verified only' },
      ],
    },
    {
      id: 'kind',
      type: 'select',
      label: 'Kind',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All kinds' },
        { value: 'yarn', label: 'Dedicated yarn shops' },
        { value: 'craft', label: 'Craft and fabric shops with yarn' },
      ],
    },
    {
      id: 'perMillion',
      type: 'toggle',
      label: 'Shade countries by shops per million people',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Shop kind and website check',
    stops: [
      { color: YARN, label: 'Dedicated yarn shop' },
      { color: CRAFT, label: 'Craft or fabric shop that sells yarn' },
      {
        color: `linear-gradient(90deg, ${fade(YARN)}, ${fade(CRAFT)})`,
        label:
          'Fainter: listed but not verified. The shop has no website of its own, or the site did not answer, and it is in OpenStreetMap or has Overture confidence 0.7 or more',
      },
      { color: CLUSTER, label: 'Cluster: several shops, with their number; zoom in or click to open it' },
      ...RATE_STEPS.map(([from, color], i) => ({
        color,
        label:
          i === 0
            ? `Country layer, shops per million people: fewer than ${RATE_STEPS[1][0]}`
            : i === RATE_STEPS.length - 1
              ? `${from} or more`
              : `${from} to ${RATE_STEPS[i + 1][0]}`,
      })),
      {
        color: 'var(--fg-muted)',
        label:
          'Shops per million people is given only for the 39 countries with 10 or more listed shops; every other country stays unshaded. The figure also reflects how well OpenStreetMap and Overture cover a country and which languages the word list knows, so read it as a floor, not as a ranking of knitting. It counts all listed shops, whatever Show and Kind say. Population: World Bank, 2023.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Verified means one thing: the shop’s own homepage, fetched once on 3 December 2026, uses words for yarn. It does not confirm opening hours or that the shop still trades.',
      },
      {
        color: 'var(--fg-muted)',
        label:
          'Left out: places Overture marks permanently closed, shops known only from Norway’s business register at what may be a home address, shops with no website that are not in OpenStreetMap and have low Overture confidence, and chains filed under other categories. © OpenStreetMap contributors, Overture Maps Foundation; the merged shop file is under the Open Database License.',
      },
    ],
  },
  bookmarks: [
    {
      label: 'Copenhagen: 39 shops within 15 km',
      description:
        'The densest city counted, and 23 of the 39 are website-verified. Denmark leads the per-person table with 44.4 shops per million people.',
      camera: { center: [12.57, 55.68], zoom: 10.3, pitch: 0 },
      controls: { show: 'all', kind: 'all', perMillion: false },
    },
    {
      label: 'Oslo: 27 shops within 15 km',
      description:
        'More than London (19) or New York (20) around a far smaller city. 22 of the 27 are website-verified.',
      camera: { center: [10.75, 59.91], zoom: 10.3, pitch: 0 },
      controls: { show: 'all', kind: 'all', perMillion: false },
    },
    {
      label: 'Berlin: 35 shops within 15 km',
      description: 'The most of the three German cities counted: Hamburg has 18 and Munich 10.',
      camera: { center: [13.4, 52.52], zoom: 10.1, pitch: 0 },
      controls: { show: 'all', kind: 'all', perMillion: false },
    },
    {
      label: 'Northernmost verified shop: Tromsø',
      description:
        'Snarby Strikkestudio at 69.65°N, the northernmost shop whose own website passed the check. OpenStreetMap has one further north, Lille nøste at 70.64°N in Båtsfjord, mapped in October 2025; no source confirmed that it trades. Set Show to all to see it, drawn faint.',
      camera: { center: [18.9565, 69.6499], zoom: 11, pitch: 0 },
      controls: { show: 'verified', kind: 'all', perMillion: false },
    },
    {
      label: 'Southernmost verified shop: Gore, New Zealand',
      description:
        'Alpaca Yarnings at 46.09°S. OpenStreetMap has Lanas El Charito further south, at 50.34°S in Patagonia, Argentina, mapped in 2021; no source confirmed that it still trades.',
      camera: { center: [168.9376, -46.0871], zoom: 11, pitch: 0 },
      controls: { show: 'verified', kind: 'all', perMillion: false },
    },
    {
      label: 'Iceland: 17 shops for 386,000 people',
      description:
        '44.1 per million, level with Denmark. Twelve are website-verified; one more is the Uppspuni mini-mill by the Þjórsá bridge near Hella.',
      camera: { center: [-19, 64.9], zoom: 4.8, pitch: 0 },
      controls: { show: 'all', kind: 'all', perMillion: true },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading yarn shops…');
    const [raw, countryFile, shapes] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('yarn-shops.geojson')),
      fetchCachedJson<CountryFile>(dataUrl('yarn-shops-countries.json')),
      fetchCachedJson<FeatureCollection>(dataUrl('crop-origins-countries.geojson')),
    ]);
    const byIso = new Map(countryFile.countries.map((c) => [c.iso, c]));
    const byM49 = new Map(countryFile.countries.filter((c) => c.m49 !== undefined).map((c) => [c.m49 as number, c]));

    // Only countries with a rate (10 shops or more) are drawn; every other shape stays unfilled.
    const rated = countryFile.countries.filter((c) => c.perMillion !== undefined && c.m49 !== undefined);
    const ratedShapes: FeatureCollection = {
      type: 'FeatureCollection',
      features: shapes.features
        .filter((f) => rated.some((c) => c.m49 === f.properties?.m49))
        .map((f): Feature => ({ ...f, properties: { m49: f.properties?.m49 } })),
    };
    const rateMatch: ExpressionSpecification = [
      'match',
      ['get', 'm49'],
      ...rated.flatMap((c) => [c.m49 as number, rateColor(c.perMillion as number)]),
      'rgba(0,0,0,0)',
    ] as unknown as ExpressionSpecification;

    const filtered = filterShops(raw, controls);
    const lightGround = hasLightGround(map);
    const font = basemapFont(map);
    const textFont = font ? { 'text-font': font } : {};
    const countryVis = controls.perMillion ? 'visible' : 'none';

    map.addSource(COUNTRY_SRC_ID, { type: 'geojson', data: ratedShapes });
    map.addSource(SRC_ID, {
      type: 'geojson',
      data: filtered,
      cluster: true,
      clusterMaxZoom: 9,
      clusterRadius: 38,
    });

    const under = firstSymbolLayer(map);
    map.addLayer(
      {
        id: COUNTRY_FILL_ID,
        type: 'fill',
        source: COUNTRY_SRC_ID,
        layout: { visibility: countryVis },
        paint: { 'fill-color': rateMatch, 'fill-opacity': RATE_OPACITY },
      },
      under
    );
    map.addLayer(
      {
        id: COUNTRY_LINE_ID,
        type: 'line',
        source: COUNTRY_SRC_ID,
        layout: { visibility: countryVis },
        paint: { 'line-color': rateMatch, 'line-width': 0.8, 'line-opacity': 0.9 },
      },
      under
    );

    map.addLayer({
      id: CLUSTER_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': CLUSTER,
        'circle-radius': ['step', ['get', 'point_count'], 11, 10, 14, 50, 18, 200, 23],
        'circle-opacity': 0.9,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.5,
      },
    });

    map.addLayer({
      id: CLUSTER_COUNT_ID,
      type: 'symbol',
      source: SRC_ID,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        ...textFont,
        'text-size': 11.5,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': '#ffffff' },
    });

    map.addLayer({
      id: POINT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 3.2, 8, 5, 13, 7.5],
        'circle-color': ['match', ['get', 'k'], 'y', YARN, CRAFT],
        'circle-opacity': ['case', ['==', ['get', 'v'], 1], 0.95, UNVERIFIED_OPACITY],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': ['case', ['==', ['get', 'v'], 1], 1.4, 0.8],
        'circle-stroke-opacity': ['case', ['==', ['get', 'v'], 1], 1, 0.75],
      },
    });

    map.addLayer({
      id: LABEL_ID,
      type: 'symbol',
      source: SRC_ID,
      minzoom: 9,
      filter: ['!', ['has', 'point_count']],
      layout: {
        'text-field': ['get', 'n'],
        ...textFont,
        'text-size': 11,
        'text-offset': [0, 1.1],
        'text-anchor': 'top',
        'text-optional': true,
        'text-max-width': 9,
        // Verified shops are placed first where labels compete for room.
        'symbol-sort-key': ['case', ['==', ['get', 'v'], 1], 0, 1],
      },
      paint: {
        'text-color': lightGround ? '#111827' : '#ffffff',
        'text-halo-color': lightGround ? '#ffffff' : '#0b1020',
        'text-halo-width': 1.6,
      },
    });

    const summarize = (fc: FeatureCollection) => {
      const verified = fc.features.filter((f) => f.properties?.v === 1).length;
      const countries = new Set(fc.features.map((f) => f.properties?.co).filter(Boolean)).size;
      onStatus(
        `${fc.features.length.toLocaleString()} shops shown in ${countries} countries · ${verified.toLocaleString()} website-verified`
      );
    };
    summarize(filtered);

    const onClusterClick = async (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f || f.geometry.type !== 'Point') return;
      const src = map.getSource(SRC_ID) as GeoJSONSource;
      try {
        const zoom = await src.getClusterExpansionZoom(f.properties?.cluster_id);
        map.easeTo({ center: f.geometry.coordinates as [number, number], zoom: Math.min(zoom + 0.5, 14), duration: 700 });
      } catch {
        // the source was replaced while the request ran
      }
    };

    const onPointClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const country = byIso.get(String(p.co ?? ''));
      const codes = String(p.s ?? '').split('');
      const props: Record<string, string | number> = {
        Kind: p.k === 'y' ? 'Dedicated yarn shop' : 'Craft or fabric shop that sells yarn',
      };
      if (p.ci) props['Town'] = String(p.ci);
      if (p.co) props['Country'] = country?.name ?? String(p.co);
      if (p.w) props['Website'] = readableSite(String(p.w));
      if (p.oh) props['Opening hours (OpenStreetMap)'] = String(p.oh);
      props['Website check'] = p.v === 1 ? 'Passed: the homepage uses words for yarn' : 'Listed, not verified';
      props['Sources'] = codes.map((c) => SOURCE_NAMES[c] ?? c).join(' · ');
      const osm = typeof p.o === 'string' ? `https://www.openstreetmap.org/${OSM_TYPES[p.o[0]]}/${p.o.slice(1)}` : undefined;
      if (osm) props['OpenStreetMap object'] = `${OSM_TYPES[p.o[0]]} ${p.o.slice(1)}`;
      onSelect({
        title: String(p.n ?? 'Yarn shop'),
        subtitle: [p.ci, country?.name ?? p.co].filter(Boolean).join(', '),
        properties: props,
        citation: codes
          .map((c) => SOURCE_CREDITS[c])
          .filter(Boolean)
          .join(' · '),
        url: typeof p.w === 'string' && p.w ? p.w : osm,
      });
    };

    const onCountryClick = (e: MapLayerMouseEvent) => {
      // A shop or a cluster under the pointer wins over the country behind it.
      if (map.queryRenderedFeatures(e.point, { layers: [POINT_ID, CLUSTER_ID] }).length) return;
      const c = byM49.get(Number(e.features?.[0]?.properties?.m49));
      if (!c || c.perMillion === undefined || c.pop === undefined) return;
      onSelect({
        title: c.name,
        subtitle: `${c.perMillion} yarn shops per million people`,
        properties: {
          'Shops listed': c.shops,
          'Website-verified': c.verified,
          'Dedicated yarn shops': c.yarn,
          [`Population (${countryFile.meta.populationYear})`]: c.pop.toLocaleString(),
          Note: 'Counts all listed shops, whatever the Show and Kind controls say. A high figure also means the sources cover the country well.',
        },
        citation:
          'Shops: © OpenStreetMap contributors (ODbL), Overture Maps Foundation. Population: World Bank, World Development Indicators, SP.POP.TOTL (CC BY 4.0). Shape: Natural Earth.',
        url: 'https://data.worldbank.org/indicator/SP.POP.TOTL',
      });
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', CLUSTER_ID, onClusterClick);
    map.on('click', POINT_ID, onPointClick);
    map.on('click', COUNTRY_FILL_ID, onCountryClick);
    for (const id of [CLUSTER_ID, POINT_ID]) {
      map.on('mouseenter', id, onEnter);
      map.on('mouseleave', id, onLeave);
    }

    return {
      update(next) {
        const data = filterShops(raw, next);
        (map.getSource(SRC_ID) as GeoJSONSource | undefined)?.setData(data);
        const vis = next.perMillion ? 'visible' : 'none';
        for (const id of [COUNTRY_FILL_ID, COUNTRY_LINE_ID]) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
        }
        summarize(data);
      },
      cleanup() {
        map.off('click', CLUSTER_ID, onClusterClick);
        map.off('click', POINT_ID, onPointClick);
        map.off('click', COUNTRY_FILL_ID, onCountryClick);
        for (const id of [CLUSTER_ID, POINT_ID]) {
          map.off('mouseenter', id, onEnter);
          map.off('mouseleave', id, onLeave);
        }
        map.getCanvas().style.cursor = '';
        for (const id of [LABEL_ID, POINT_ID, CLUSTER_COUNT_ID, CLUSTER_ID, COUNTRY_LINE_ID, COUNTRY_FILL_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const id of [SRC_ID, COUNTRY_SRC_ID]) {
          if (map.getSource(id)) map.removeSource(id);
        }
      },
    };
  },
});
