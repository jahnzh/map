import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const IXP_SRC = 'internet-ixps-src';
const ROOT_SRC = 'root-dns-src';
const CABLES_SRC = 'ixp-cables-underlay-src';

const CABLES_LINE = 'ixp-cables-underlay-line';
const ROOT_DOT = 'ixp-root-dns-dot';
const IXP_GLOW = 'ixp-points-glow';
const IXP_DOT = 'ixp-points-dot';
const IXP_LBL = 'ixp-points-label';

function buildIxpFilter(minPeers: number): FilterSpecification {
  return ['>=', ['coalesce', ['get', 'netCount'], 0], minPeers];
}

function buildRootFilter(letter: string): FilterSpecification {
  if (letter === 'all') return ['has', 'letter'];
  return ['==', ['get', 'letter'], letter];
}

export default defineView({
  id: 'internet-ixps',
  category: 'infrastructure',
  order: 25,
  title: 'Global Internet Exchanges & Root DNS',
  shortTitle: 'IXPs & Root DNS',
  badge: 'PeeringDB',
  subtitle:
    'The hidden peering hubs where networks exchange traffic (PeeringDB IXPs) alongside the 13 global DNS Root Server anycast constellations.',
  tags: ['internet', 'infrastructure', 'peering', 'dns', 'ixp', 'cables'],
  source: {
    label: 'PeeringDB Public API · root-servers.org (RSSAC) · TeleGeography',
    url: 'https://www.peeringdb.com/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [10, 34], zoom: 2.1, pitch: 10 },
  },
  controls: [
    {
      id: 'minPeers',
      type: 'range',
      label: 'Min Peering Networks',
      min: 0,
      max: 300,
      step: 10,
      defaultValue: 0,
      format: (v) => (v === 0 ? 'All IXPs' : `${v}+ networks`),
    },
    {
      id: 'showRootDns',
      type: 'toggle',
      label: 'Root DNS Anycast Nodes (A–M)',
      defaultValue: true,
    },
    {
      id: 'showCables',
      type: 'toggle',
      label: 'Submarine Cable Backbone',
      defaultValue: true,
    },
    {
      id: 'rootLetter',
      type: 'select',
      label: 'Root Server Filter',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Root Servers (A–M)' },
        { value: 'A', label: 'A-Root · Verisign' },
        { value: 'B', label: 'B-Root · USC-ISI' },
        { value: 'C', label: 'C-Root · Cogent' },
        { value: 'D', label: 'D-Root · Univ. of Maryland' },
        { value: 'E', label: 'E-Root · NASA' },
        { value: 'F', label: 'F-Root · ISC' },
        { value: 'G', label: 'G-Root · US DoD NIC' },
        { value: 'H', label: 'H-Root · US Army ARL' },
        { value: 'I', label: 'I-Root · Netnod (Sweden)' },
        { value: 'J', label: 'J-Root · Verisign' },
        { value: 'K', label: 'K-Root · RIPE NCC' },
        { value: 'L', label: 'L-Root · ICANN' },
        { value: 'M', label: 'M-Root · WIDE Project' },
      ],
    },
  ],
  legend: {
    title: 'Internet Core Layer',
    stops: [
      { color: '#22d3ee', label: 'Mega-IXP (500+ peering networks)' },
      { color: '#6366f1', label: 'Regional IXP (1–499 networks)' },
      { color: '#fb7185', label: 'DNS Root Anycast Instance (A–M)' },
      { color: '#0284c7', label: 'Submarine Fiber Underlay' },
    ],
  },
  bookmarks: [
    {
      label: 'Frankfurt & Amsterdam Core (DE-CIX / AMS-IX)',
      description: 'Europe’s twin interconnection titans anchoring global peering',
      camera: { center: [6.8, 51.2], zoom: 5.6, pitch: 22 },
    },
    {
      label: 'São Paulo (IX.br Mega-Exchange)',
      description: 'World’s largest IXP by connected networks (>1,800 PeeringDB networks)',
      camera: { center: [-46.63, -23.55], zoom: 6.5, pitch: 20 },
    },
    {
      label: 'Ashburn & US East Coast',
      description: 'Equinix Ashburn & New York peering corridor meeting Trans-Atlantic cables',
      camera: { center: [-75.8, 39.8], zoom: 5.8, pitch: 20 },
    },
    {
      label: 'Singapore & Tokyo Hubs',
      description: 'Asia-Pacific’s core subsea-to-peering gateways (SGIX, Equinix SG, JPNAP, BBIX)',
      camera: { center: [122.0, 20.0], zoom: 3.4, pitch: 15 },
    },
    {
      label: 'Nordic Peering (Oslo / Stockholm)',
      description: 'NIX Oslo, Netnod Stockholm (I-Root home) & Nordic fiber exchanges',
      camera: { center: [14.5, 59.5], zoom: 5.3, pitch: 20 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    let cancelled = false;
    onStatus('Loading PeeringDB IXPs, Root DNS anycast sites & subsea cables…');

    const [ixps, roots, cables] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('internet-ixps.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('root-dns.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('submarine-cables.geojson')),
    ]);

    if (cancelled) {
      return { cleanup() {} };
    }

    map.addSource(CABLES_SRC, { type: 'geojson', data: cables });
    map.addSource(ROOT_SRC, { type: 'geojson', data: roots });
    map.addSource(IXP_SRC, { type: 'geojson', data: ixps });

    const minPeers = Number(controls.minPeers ?? 0);
    const showRootDns = Boolean(controls.showRootDns ?? true);
    const showCables = Boolean(controls.showCables ?? true);
    const rootLetter = String(controls.rootLetter ?? 'all');

    map.addLayer({
      id: CABLES_LINE,
      type: 'line',
      source: CABLES_SRC,
      layout: { visibility: showCables ? 'visible' : 'none' },
      paint: {
        'line-color': '#0284c7',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.7, 6, 1.4],
        'line-opacity': 0.28,
      },
    });

    map.addLayer({
      id: ROOT_DOT,
      type: 'circle',
      source: ROOT_SRC,
      layout: { visibility: showRootDns ? 'visible' : 'none' },
      filter: buildRootFilter(rootLetter),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 2.0, 5, 3.6, 10, 5.5],
        'circle-color': [
          'match',
          ['get', 'letter'],
          'A', '#f59e0b',
          'J', '#f59e0b',
          'F', '#fb7185',
          'I', '#f43f5e',
          'K', '#fb923c',
          'L', '#fda4af',
          'E', '#fbbf24',
          'D', '#f97316',
          '#fb7185',
        ],
        'circle-opacity': 0.78,
        'circle-stroke-color': '#1e1b4b',
        'circle-stroke-width': 0.6,
      },
    });

    map.addLayer({
      id: IXP_GLOW,
      type: 'circle',
      source: IXP_SRC,
      filter: buildIxpFilter(minPeers),
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'netCount'], 1],
          1, 6,
          100, 12,
          500, 22,
          2000, 32,
        ],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'netCount'], 1],
          1, '#6366f1',
          200, '#38bdf8',
          600, '#22d3ee',
        ],
        'circle-opacity': 0.22,
        'circle-blur': 0.9,
      },
    });

    map.addLayer({
      id: IXP_DOT,
      type: 'circle',
      source: IXP_SRC,
      filter: buildIxpFilter(minPeers),
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'netCount'], 1],
          1, 2.6,
          50, 4.5,
          250, 7.5,
          1000, 11.5,
          2500, 15,
        ],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'netCount'], 1],
          1, '#818cf8',
          100, '#38bdf8',
          400, '#22d3ee',
          1000, '#67e8f9',
        ],
        'circle-opacity': 0.92,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'netCount'], 1],
          1, 0.5,
          300, 1.5,
        ],
      },
    });

    map.addLayer({
      id: IXP_LBL,
      type: 'symbol',
      source: IXP_SRC,
      filter: buildIxpFilter(Math.max(minPeers, 280)),
      layout: {
        'text-field': ['get', 'name'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 2, 10, 6, 12],
        'text-offset': [0, 1.25],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#e0f2fe',
        'text-halo-color': '#090d16',
        'text-halo-width': 1.4,
      },
    });

    onStatus(
      `${ixps.features.length.toLocaleString()} IXPs · ${roots.features.length.toLocaleString()} Root DNS anycast sites`
    );

    const onIxpClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const props: Record<string, string | number> = {
        'Peering Networks': Number(p.netCount ?? 0).toLocaleString(),
        Facilities: Number(p.facCount ?? 0).toLocaleString(),
        Location: [p.city, p.country].filter(Boolean).join(', ') || 'Global',
        Region: String(p.region ?? ''),
      };
      const url = p.website
        ? String(p.website)
        : p.id
          ? `https://www.peeringdb.com/ix/${p.id}`
          : undefined;
      onSelect({
        title: String(p.name ?? 'Internet Exchange'),
        subtitle: `IXP · ${Number(p.netCount ?? 0).toLocaleString()} connected networks`,
        properties: props,
        citation: 'Source: PeeringDB Public API',
        url,
      });
    };

    const onRootClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const letter = String(p.letter ?? '?');
      const props: Record<string, string | number> = {
        Operator: String(p.operator ?? ''),
        Location: [p.town, p.country].filter(Boolean).join(', ') || 'Unknown',
        'Anycast Instances': Number(p.instances ?? 1),
      };
      if (p.ipv4) props['IPv4 Anycast'] = String(p.ipv4);
      if (p.ipv6) props['IPv6 Anycast'] = String(p.ipv6);
      if (p.asn) props['Origin ASN'] = `AS${p.asn}`;
      onSelect({
        title: `${letter}-Root DNS Anycast Node`,
        subtitle: `${p.town ? `${p.town}, ` : ''}${p.country ?? ''}`,
        properties: props,
        citation: 'Source: root-servers.org (RSSAC)',
        url: `https://root-servers.org/`,
      });
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', IXP_DOT, onIxpClick);
    map.on('click', ROOT_DOT, onRootClick);
    map.on('mouseenter', IXP_DOT, onEnter);
    map.on('mouseleave', IXP_DOT, onLeave);
    map.on('mouseenter', ROOT_DOT, onEnter);
    map.on('mouseleave', ROOT_DOT, onLeave);

    return {
      update(next) {
        const peers = Number(next.minPeers ?? 0);
        const showRoots = Boolean(next.showRootDns ?? true);
        const cablesVis = Boolean(next.showCables ?? true);
        const letter = String(next.rootLetter ?? 'all');

        const ixpFilter = buildIxpFilter(peers);
        if (map.getLayer(IXP_GLOW)) map.setFilter(IXP_GLOW, ixpFilter);
        if (map.getLayer(IXP_DOT)) map.setFilter(IXP_DOT, ixpFilter);
        if (map.getLayer(IXP_LBL)) {
          map.setFilter(IXP_LBL, buildIxpFilter(Math.max(peers, 280)));
        }
        if (map.getLayer(ROOT_DOT)) {
          map.setLayoutProperty(ROOT_DOT, 'visibility', showRoots ? 'visible' : 'none');
          map.setFilter(ROOT_DOT, buildRootFilter(letter));
        }
        if (map.getLayer(CABLES_LINE)) {
          map.setLayoutProperty(CABLES_LINE, 'visibility', cablesVis ? 'visible' : 'none');
        }
      },
      cleanup() {
        cancelled = true;
        map.off('click', IXP_DOT, onIxpClick);
        map.off('click', ROOT_DOT, onRootClick);
        map.off('mouseenter', IXP_DOT, onEnter);
        map.off('mouseleave', IXP_DOT, onLeave);
        map.off('mouseenter', ROOT_DOT, onEnter);
        map.off('mouseleave', ROOT_DOT, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [IXP_LBL, IXP_DOT, IXP_GLOW, ROOT_DOT, CABLES_LINE]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const src of [IXP_SRC, ROOT_SRC, CABLES_SRC]) {
          if (map.getSource(src)) map.removeSource(src);
        }
      },
    };
  },
});
