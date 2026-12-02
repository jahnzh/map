import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { defineView, greatCircleArcSegments } from '../../lib/view-types';

interface SupplyNode {
  id: string;
  name: string;
  role: 'Lithography & Materials' | 'Leading-Edge Fab' | 'HBM Memory' | 'AI Compute Cluster';
  stage: number;
  coords: [number, number];
  fact: string;
  confidence: string;
  citation: string;
}

const NODES: SupplyNode[] = [
  {
    id: 'asml',
    name: 'ASML Veldhoven HQ',
    role: 'Lithography & Materials',
    stage: 1,
    coords: [5.414, 51.404],
    fact: 'Sole global manufacturer of Extreme Ultraviolet (EUV) lithography systems',
    confidence: 'High (0.99)',
    citation: 'ASML Form 20-F Annual Filing',
  },
  {
    id: 'tokyo-resists',
    name: 'Tokyo / JSR Photoresist Cluster',
    role: 'Lithography & Materials',
    stage: 1,
    coords: [139.745, 35.664],
    fact: 'Supplies ~75% of global EUV photoresists & specialty semiconductor chemicals',
    confidence: 'High (0.91)',
    citation: 'METI Semiconductor Strategy Report',
  },
  {
    id: 'greenbushes',
    name: 'Greenbushes Spodumene Mine',
    role: 'Lithography & Materials',
    stage: 1,
    coords: [116.058, -33.861],
    fact: 'World’s largest hard-rock lithium deposit feeding grid & battery storage',
    confidence: 'High (0.96)',
    citation: 'USGS Mineral Commodity Summaries',
  },
  {
    id: 'skhynix',
    name: 'SK Hynix Icheon Campus',
    role: 'HBM Memory',
    stage: 2,
    coords: [127.489, 37.251],
    fact: 'Primary global production hub for HBM3E high-bandwidth memory stacks',
    confidence: 'High (0.94)',
    citation: 'SK Hynix Investor Disclosures',
  },
  {
    id: 'tsmc-18',
    name: 'TSMC Fab 18 (Tainan Science Park)',
    role: 'Leading-Edge Fab',
    stage: 2,
    coords: [120.276, 23.112],
    fact: 'Flagship 3nm & 5nm logic fab + CoWoS advanced packaging ecosystem',
    confidence: 'High (0.98)',
    citation: 'TSMC Annual Report + Southern Taiwan Science Park',
  },
  {
    id: 'tsmc-az',
    name: 'TSMC Arizona Fab 21 (Phoenix)',
    role: 'Leading-Edge Fab',
    stage: 2,
    coords: [-112.148, 33.779],
    fact: 'US domestic 4nm/3nm expansion backed by CHIPS Act funding',
    confidence: 'High (0.95)',
    citation: 'US Dept. of Commerce CHIPS Disclosures',
  },
  {
    id: 'nova',
    name: 'Northern Virginia (Ashburn Data Center Alley)',
    role: 'AI Compute Cluster',
    stage: 3,
    coords: [-77.487, 39.043],
    fact: 'Largest concentration of hyperscale & AI compute capacity on Earth (>3.5 GW)',
    confidence: 'High (0.93)',
    citation: 'Loudoun County GIS + Dominion Energy Forecasts',
  },
  {
    id: 'memphis',
    name: 'Memphis Supercluster',
    role: 'AI Compute Cluster',
    stage: 3,
    coords: [-90.149, 35.069],
    fact: 'Single-site 100k+ GPU training cluster in southwest Memphis',
    confidence: 'High (0.92)',
    citation: 'MLGW Utility Filings + Local Permits',
  },
  {
    id: 'dublin',
    name: 'Dublin Cloud & AI Corridor',
    role: 'AI Compute Cluster',
    stage: 3,
    coords: [-6.415, 53.329],
    fact: 'European hyperscale hub accounting for >20% of Irish national electricity load',
    confidence: 'High (0.95)',
    citation: 'CSO Ireland / EirGrid Metered Data',
  },
  {
    id: 'tokyo-dc',
    name: 'Greater Tokyo / Inzai AI Hub',
    role: 'AI Compute Cluster',
    stage: 3,
    coords: [140.145, 35.832],
    fact: 'Primary East Asia cloud & sovereign AI cluster northeast of Tokyo',
    confidence: 'Med-High (0.89)',
    citation: 'Agent Synthesis (Press Releases + Substation Filings)',
  },
];

const ARCS = [
  { from: 'asml', to: 'tsmc-18', stage: 2, label: 'EUV Lithography Scanners' },
  { from: 'asml', to: 'tsmc-az', stage: 2, label: 'EUV Scanners → Phoenix' },
  { from: 'tokyo-resists', to: 'tsmc-18', stage: 2, label: 'EUV Photoresists & Ultrapure Chemicals' },
  { from: 'skhynix', to: 'tsmc-18', stage: 2, label: 'HBM3E Stacks → CoWoS Packaging' },
  { from: 'greenbushes', to: 'skhynix', stage: 2, label: 'Refined Battery / Grid Storage Feedstock' },
  { from: 'tsmc-18', to: 'nova', stage: 3, label: 'Packaged AI Accelerators (Trans-Pacific)' },
  { from: 'tsmc-18', to: 'memphis', stage: 3, label: 'Packaged AI Accelerators' },
  { from: 'tsmc-18', to: 'dublin', stage: 3, label: 'EU AI Cluster Shipments' },
  { from: 'tsmc-18', to: 'tokyo-dc', stage: 3, label: 'Regional AI Accelerator Supply' },
  { from: 'tsmc-az', to: 'nova', stage: 3, label: 'Domestic US Silicon Supply' },
];

const NODES_SRC = 'ai-nodes-src';
const ARCS_SRC = 'ai-arcs-src';
const ARC_GLOW = 'ai-arcs-glow';
const ARC_LINE = 'ai-arcs-line';
const NODE_DOT = 'ai-nodes-dot';
const NODE_LBL = 'ai-nodes-lbl';

export default defineView({
  id: 'ai-supply-chain',
  category: 'agent',
  order: 16,
  title: 'AI Silicon Supply Chain (Agent-Synthesized)',
  shortTitle: 'AI Supply Chain',
  badge: 'Agent Built',
  subtitle: 'Example prose-to-geo dataset with great-circle routes, clickable citations, and facility-level coordinates.',
  tags: ['agent', 'supply-chain', 'geopolitics'],
  source: {
    label: 'Agent Synthesis (Filings, Permits & Public Reports)',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [110, 32], zoom: 2.0, pitch: 15 },
  },
  controls: [
    {
      id: 'maxStage',
      type: 'range',
      label: 'Supply Chain Depth',
      min: 1,
      max: 3,
      step: 1,
      defaultValue: 3,
      format: (v) =>
        v === 1 ? 'Stage 1: Upstream' : v === 2 ? 'Stage 1–2: Fabs & HBM' : 'All 3 Stages (Full)',
    },
    {
      id: 'showLabels',
      type: 'toggle',
      label: 'Facility Labels',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Facility Role',
    stops: [
      { color: '#38bdf8', label: 'Lithography & Materials' },
      { color: '#a855f7', label: 'Fabs & HBM Packaging' },
      { color: '#f59e0b', label: 'AI Compute Clusters' },
    ],
  },
  bookmarks: [
    {
      label: 'TSMC Fab 18 — Tainan (Zoom z13)',
      description: 'Zoom right down to the actual science park roads & footprint',
      camera: { center: [120.276, 23.112], zoom: 13.2, pitch: 45, bearing: 15 },
    },
    {
      label: 'Ashburn Data Center Alley (Zoom z12.5)',
      description: 'See street-level Northern Virginia datacenter corridor',
      camera: { center: [-77.487, 39.043], zoom: 12.5, pitch: 42 },
    },
    {
      label: 'ASML Veldhoven (Zoom z13)',
      description: 'Single European chokepoint for global EUV lithography',
      camera: { center: [5.414, 51.404], zoom: 13.2, pitch: 40 },
    },
    {
      label: 'Global Pacific Overview',
      description: 'Full trans-Pacific silicon flow across the 3D globe',
      camera: { center: [-165, 32], zoom: 1.9, pitch: 12 },
    },
  ],
  mount(map, controls, onSelect, onStatus) {
    const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));

    const nodesGeoJson: FeatureCollection = {
      type: 'FeatureCollection',
      features: NODES.map((n) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: n.coords },
        properties: { ...n },
      })),
    };

    const arcsGeoJson: FeatureCollection = {
      type: 'FeatureCollection',
      features: ARCS.map((a) => ({
        type: 'Feature',
        geometry: {
          type: 'MultiLineString',
          coordinates: greatCircleArcSegments(byId[a.from].coords, byId[a.to].coords, 72),
        },
        properties: {
          label: a.label,
          stage: a.stage,
          fromName: byId[a.from].name,
          toName: byId[a.to].name,
        },
      })),
    };

    map.addSource(NODES_SRC, { type: 'geojson', data: nodesGeoJson });
    map.addSource(ARCS_SRC, { type: 'geojson', data: arcsGeoJson });

    const maxStage = Number(controls.maxStage ?? 3);
    const showLabels = Boolean(controls.showLabels ?? true);

    map.addLayer({
      id: ARC_GLOW,
      type: 'line',
      source: ARCS_SRC,
      filter: ['<=', ['get', 'stage'], maxStage],
      paint: {
        'line-color': ['match', ['get', 'stage'], 2, '#a855f7', '#f59e0b'],
        'line-width': 7,
        'line-opacity': 0.22,
        'line-blur': 5,
      },
    });

    map.addLayer({
      id: ARC_LINE,
      type: 'line',
      source: ARCS_SRC,
      filter: ['<=', ['get', 'stage'], maxStage],
      paint: {
        'line-color': ['match', ['get', 'stage'], 2, '#c084fc', '#fbbf24'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.8, 8, 3.2],
        'line-opacity': 0.9,
      },
    });

    map.addLayer({
      id: NODE_DOT,
      type: 'circle',
      source: NODES_SRC,
      filter: ['<=', ['get', 'stage'], maxStage],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 6, 8, 9, 14, 12],
        'circle-color': [
          'match',
          ['get', 'stage'],
          1, '#38bdf8',
          2, '#a855f7',
          '#f59e0b',
        ],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });

    map.addLayer({
      id: NODE_LBL,
      type: 'symbol',
      source: NODES_SRC,
      filter: ['<=', ['get', 'stage'], maxStage],
      layout: {
        visibility: showLabels ? 'visible' : 'none',
        'text-field': ['get', 'name'],
        'text-size': 11,
        'text-offset': [0, 1.35],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#f1f5f9',
        'text-halo-color': '#090d16',
        'text-halo-width': 1.5,
      },
    });

    onStatus(`10 verified facilities · 10 great-circle supply corridors`);

    const onClickNode = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: String(p.name),
        subtitle: String(p.role),
        properties: {
          Stage: `Stage ${p.stage}`,
          Significance: String(p.fact),
          'Agent Confidence': String(p.confidence),
        },
        citation: `Source: ${p.citation}`,
      });
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', NODE_DOT, onClickNode);
    map.on('mouseenter', NODE_DOT, onEnter);
    map.on('mouseleave', NODE_DOT, onLeave);

    return {
      update(next) {
        const st = Number(next.maxStage ?? 3);
        const lbl = Boolean(next.showLabels ?? true);
        const filter: FilterSpecification = ['<=', ['get', 'stage'], st];
        for (const id of [ARC_GLOW, ARC_LINE, NODE_DOT, NODE_LBL]) {
          if (map.getLayer(id)) map.setFilter(id, filter);
        }
        if (map.getLayer(NODE_LBL)) {
          map.setLayoutProperty(NODE_LBL, 'visibility', lbl ? 'visible' : 'none');
        }
      },
      cleanup() {
        map.off('click', NODE_DOT, onClickNode);
        map.off('mouseenter', NODE_DOT, onEnter);
        map.off('mouseleave', NODE_DOT, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [NODE_LBL, NODE_DOT, ARC_LINE, ARC_GLOW]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(NODES_SRC)) map.removeSource(NODES_SRC);
        if (map.getSource(ARCS_SRC)) map.removeSource(ARCS_SRC);
      },
    };
  },
});
