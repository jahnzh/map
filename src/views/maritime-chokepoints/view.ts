import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const LANES_SRC = 'maritime-lanes-src';
const PORTS_SRC = 'maritime-ports-src';
const CHOKE_SRC = 'maritime-chokepoints-src';

const LANES_GLOW = 'maritime-lanes-glow';
const LANES_SOLID = 'maritime-lanes-solid';
const LANES_REROUTE = 'maritime-lanes-reroute';
const PORTS_DOT = 'maritime-ports-dot';
const PORTS_LBL = 'maritime-ports-lbl';
const CHOKE_RING = 'maritime-chokepoints-ring';
const CHOKE_DOT = 'maritime-chokepoints-dot';
const CHOKE_LBL = 'maritime-chokepoints-lbl';

const PORTWATCH_DAILY_URL =
  'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query';

type DailyObservation = {
  date: string;
  portid: string;
  n_total: number | null;
  n_tanker: number | null;
  n_container: number | null;
};

function buildSolidLaneFilter(tier: string): FilterSpecification {
  if (tier === 'Reroute / Alternate') return ['==', ['get', 'tier'], '__none__'];
  if (tier === 'all') return ['!=', ['get', 'tier'], 'Reroute / Alternate'];
  return ['==', ['get', 'tier'], tier];
}

function buildRerouteFilter(tier: string): FilterSpecification {
  if (tier === 'all' || tier === 'Reroute / Alternate') {
    return ['==', ['get', 'tier'], 'Reroute / Alternate'];
  }
  return ['==', ['get', 'tier'], '__none__'];
}

function buildGlowFilter(tier: string): FilterSpecification {
  if (tier === 'all') return ['has', 'tier'];
  return ['==', ['get', 'tier'], tier];
}

async function fetchLatestPortWatchDaily(): Promise<Map<string, DailyObservation>> {
  const query = new URLSearchParams({
    f: 'json',
    where: '1=1',
    outFields: 'date,portid,portname,n_total,n_tanker,n_container',
    orderByFields: 'date DESC,portid',
    resultRecordCount: '150',
    returnGeometry: 'false',
  });
  const response = await fetch(`${PORTWATCH_DAILY_URL}?${query}`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`IMF PortWatch HTTP ${response.status}`);
  const data = (await response.json()) as {
    error?: unknown;
    features?: { attributes: DailyObservation }[];
  };
  if (data.error || !Array.isArray(data.features)) throw new Error('Invalid IMF PortWatch response');
  const rows = new Map<string, DailyObservation>();
  for (const feature of data.features) {
    const row = feature.attributes;
    if (row?.portid && !rows.has(row.portid)) rows.set(row.portid, row);
  }
  return rows;
}

function formatVesselCount(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return 'Not available';
  return `${Number(value).toLocaleString()} vessels`;
}

export default defineView({
  id: 'maritime-chokepoints',
  category: 'infrastructure',
  order: 26,
  title: 'Global Shipping Lanes & Maritime Chokepoints',
  shortTitle: 'Maritime Chokepoints',
  badge: 'Trade Flows',
  subtitle:
    'Schematic ocean corridors through 18 strategic chokepoints and 99 major ports, with IMF PortWatch AIS-derived daily vessel counts where available. Corridor lines are illustrative—not measured flows or navigation routes.',
  tags: ['shipping', 'maritime', 'trade', 'chokepoints', 'ports', 'geopolitics'],
  source: {
    label: 'IMF PortWatch · US EIA · UNCTAD · Lloyd’s List Ports',
    url: 'https://portwatch.imf.org/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [48, 22], zoom: 2.1, pitch: 12 },
  },
  controls: [
    {
      id: 'corridorFilter',
      type: 'select',
      label: 'Shipping Corridor Tier',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Corridors' },
        { value: 'Primary Trunk', label: 'Primary Trunk' },
        { value: 'Energy Corridor', label: 'Energy Corridor' },
        { value: 'Reroute / Alternate', label: 'Cape & Alternate Reroutes' },
      ],
    },
    {
      id: 'showChokepoints',
      type: 'toggle',
      label: 'Strategic Chokepoints',
      defaultValue: true,
    },
    {
      id: 'showPorts',
      type: 'toggle',
      label: 'Major Global Ports',
      defaultValue: true,
    },
    {
      id: 'showLabels',
      type: 'toggle',
      label: 'Chokepoint & Hub Labels',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Maritime Network',
    stops: [
      { color: '#2dd4bf', label: 'Illustrative Primary Trunk Corridor' },
      { color: '#f59e0b', label: 'Illustrative Energy & Bulk Corridor' },
      { color: '#c084fc', label: 'Cape / Arctic Alternate Reroute (dashed)' },
      { color: '#38bdf8', label: 'Major Global Port (sized by volume)' },
      { color: '#f43f5e', label: 'Strategic Maritime Chokepoint' },
    ],
  },
  bookmarks: [
    {
      label: 'Red Sea — Suez & Bab el-Mandeb',
      description: 'Twin bottlenecks governing ~12% of global trade & ~30% of container traffic',
      camera: { center: [38.5, 21.5], zoom: 4.3, pitch: 18 },
    },
    {
      label: 'Strait of Malacca & Singapore',
      description: '250+ ships/day threading the 2.8 km Phillips Channel into Singapore',
      camera: { center: [102.5, 2.2], zoom: 5.8, pitch: 22 },
    },
    {
      label: 'Strait of Hormuz',
      description: 'World’s most vital oil & LNG chokepoint (~20% of global petroleum & LNG)',
      camera: { center: [55.2, 26.2], zoom: 5.8, pitch: 22 },
    },
    {
      label: 'Panama Canal',
      description: 'Neopanamax interoceanic locks linking Asia to the US East Coast',
      camera: { center: [-79.8, 9.2], zoom: 6.4, pitch: 22 },
    },
    {
      label: 'English Channel & Rotterdam–Antwerp',
      description: 'World’s busiest commercial shipping lane feeding Europe’s mega-ports',
      camera: { center: [2.8, 51.3], zoom: 5.8, pitch: 22 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    let cancelled = false;
    onStatus('Loading global shipping corridors, ports & maritime chokepoints…');

    const [lanes, ports, chokepoints, daily] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('shipping-lanes.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('major-ports.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('maritime-chokepoints.geojson')),
      fetchLatestPortWatchDaily().catch(() => new Map<string, DailyObservation>()),
    ]);

    if (cancelled) {
      return { cleanup() {} };
    }

    map.addSource(LANES_SRC, { type: 'geojson', data: lanes });
    map.addSource(PORTS_SRC, { type: 'geojson', data: ports });
    map.addSource(CHOKE_SRC, { type: 'geojson', data: chokepoints });

    const corridorFilter = String(controls.corridorFilter ?? 'all');
    const showChokepoints = Boolean(controls.showChokepoints ?? true);
    const showPorts = Boolean(controls.showPorts ?? true);
    const showLabels = Boolean(controls.showLabels ?? true);

    map.addLayer({
      id: LANES_GLOW,
      type: 'line',
      source: LANES_SRC,
      filter: buildGlowFilter(corridorFilter),
      paint: {
        'line-color': [
          'match',
          ['get', 'tier'],
          'Primary Trunk', '#14b8a6',
          'Energy Corridor', '#f59e0b',
          '#a855f7',
        ],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 5.5, 6, 9],
        'line-opacity': 0.2,
        'line-blur': 4,
      },
    });

    map.addLayer({
      id: LANES_SOLID,
      type: 'line',
      source: LANES_SRC,
      filter: buildSolidLaneFilter(corridorFilter),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': [
          'match',
          ['get', 'tier'],
          'Primary Trunk', '#2dd4bf',
          '#fbbf24',
        ],
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.8, 6, 3.0],
        'line-opacity': 0.88,
      },
    });

    map.addLayer({
      id: LANES_REROUTE,
      type: 'line',
      source: LANES_SRC,
      filter: buildRerouteFilter(corridorFilter),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#c084fc',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.6, 6, 2.6],
        'line-opacity': 0.82,
        'line-dasharray': [4, 3],
      },
    });

    map.addLayer({
      id: PORTS_DOT,
      type: 'circle',
      source: PORTS_SRC,
      layout: { visibility: showPorts ? 'visible' : 'none' },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'scale'], 5],
          4, 3.2,
          12, 5.5,
          30, 8.5,
          50, 11.5,
        ],
        'circle-color': [
          'match',
          ['get', 'type'],
          'Energy & LNG', '#fbbf24',
          'Bulk', '#94a3b8',
          'Multi-purpose', '#60a5fa',
          '#38bdf8',
        ],
        'circle-opacity': 0.9,
        'circle-stroke-color': '#0f172a',
        'circle-stroke-width': 1.1,
      },
    });

    map.addLayer({
      id: PORTS_LBL,
      type: 'symbol',
      source: PORTS_SRC,
      filter: ['>=', ['coalesce', ['get', 'scale'], 0], 11],
      layout: {
        visibility: showPorts && showLabels ? 'visible' : 'none',
        'text-field': ['get', 'name'],
        'text-size': 10,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#bae6fd',
        'text-halo-color': '#090d16',
        'text-halo-width': 1.3,
      },
    });

    map.addLayer({
      id: CHOKE_RING,
      type: 'circle',
      source: CHOKE_SRC,
      layout: { visibility: showChokepoints ? 'visible' : 'none' },
      paint: {
        'circle-radius': [
          'match',
          ['get', 'riskLevel'],
          'Critical', 16,
          'High', 13,
          10.5,
        ],
        'circle-color': 'rgba(244, 63, 94, 0.14)',
        'circle-stroke-color': [
          'match',
          ['get', 'riskLevel'],
          'Critical', '#f43f5e',
          'High', '#fb923c',
          '#f59e0b',
        ],
        'circle-stroke-width': 1.6,
        'circle-stroke-opacity': 0.85,
      },
    });

    map.addLayer({
      id: CHOKE_DOT,
      type: 'circle',
      source: CHOKE_SRC,
      layout: { visibility: showChokepoints ? 'visible' : 'none' },
      paint: {
        'circle-radius': [
          'match',
          ['get', 'riskLevel'],
          'Critical', 6.5,
          'High', 5.5,
          4.8,
        ],
        'circle-color': [
          'match',
          ['get', 'riskLevel'],
          'Critical', '#f43f5e',
          'High', '#f97316',
          '#fbbf24',
        ],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.8,
      },
    });

    map.addLayer({
      id: CHOKE_LBL,
      type: 'symbol',
      source: CHOKE_SRC,
      layout: {
        visibility: showChokepoints && showLabels ? 'visible' : 'none',
        'text-field': ['get', 'name'],
        'text-size': 11,
        'text-offset': [0, 1.5],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#ffe4e6',
        'text-halo-color': '#090d16',
        'text-halo-width': 1.6,
      },
    });

    const dailyDates = [...daily.values()].map((row) => row.date).filter(Boolean).sort();
    const dailyStamp = dailyDates.length ? dailyDates[dailyDates.length - 1] : null;
    onStatus(
      dailyStamp
        ? `${chokepoints.features.length} chokepoints · ${ports.features.length} major ports · ${lanes.features.length} schematic corridors · IMF PortWatch through ${dailyStamp}`
        : `${chokepoints.features.length} chokepoints · ${ports.features.length} major ports · ${lanes.features.length} schematic corridors · dated transit estimates`
    );

    const onChokeClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const row = daily.get(String(p.portwatchId ?? ''));
      const properties: Record<string, string | number> = {
        'IMF observation date': String(row?.date ?? 'No live series for this point'),
        'Vessels on that date': row ? formatVesselCount(row.n_total) : 'Not available',
        'Tankers on that date': row ? formatVesselCount(row.n_tanker) : 'Not available',
        'Container vessels on that date': row ? formatVesselCount(row.n_container) : 'Not available',
        'Published transit context': String(p.dailyTransits ?? ''),
        'Global Trade Share': String(p.tradeShare ?? ''),
        'Oil & LNG Flow': String(p.oilFlow ?? ''),
        'Physical Constraints': String(p.constraints ?? ''),
        'Disruption Risks': String(p.disruptionRisks ?? ''),
        'Data used': row
          ? 'Latest fetched PortWatch AIS-derived observation'
          : 'Bundled published transit context (no PortWatch series matched)',
      };
      onSelect({
        title: String(p.name ?? 'Maritime Chokepoint'),
        subtitle: `${p.countries ?? ''} · ${p.riskLevel ?? 'Strategic'} Sensitivity`,
        properties,
        citation: `Source: ${p.citation ?? 'IMF PortWatch / EIA / UNCTAD'}. PortWatch counts are AIS-derived daily indicators, not live vessel positions.`,
        url: 'https://portwatch.imf.org/',
      });
    };

    const onPortClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: String(p.name ?? 'Major Port'),
        subtitle: `${p.country ?? ''} · ${p.type ?? 'Port'}`,
        properties: {
          'Global Standing': String(p.rank ?? ''),
          'Annual Throughput': String(p.throughput ?? ''),
          'Port Type': String(p.type ?? ''),
          Region: String(p.region ?? ''),
        },
        citation: `Source: ${p.citation ?? 'UNCTAD / Lloyd’s List'}`,
      });
    };

    const onLaneClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: String(p.name ?? 'Shipping Corridor'),
        subtitle: `${p.tier ?? 'Ocean'} Maritime Corridor`,
        properties: {
          'Trade Volume': String(p.volume ?? ''),
          'Key Chokepoints': String(p.chokepoints ?? ''),
          Overview: String(p.notes ?? ''),
        },
        citation:
          'Curated schematic corridor through named chokepoints — not a measured flow, AIS track, or navigational chart. Context from IMF PortWatch · UNCTAD · US EIA.',
      });
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', CHOKE_DOT, onChokeClick);
    map.on('click', PORTS_DOT, onPortClick);
    map.on('click', LANES_SOLID, onLaneClick);
    map.on('click', LANES_REROUTE, onLaneClick);

    for (const lyr of [CHOKE_DOT, PORTS_DOT, LANES_SOLID, LANES_REROUTE]) {
      map.on('mouseenter', lyr, onEnter);
      map.on('mouseleave', lyr, onLeave);
    }

    return {
      update(next) {
        const tier = String(next.corridorFilter ?? 'all');
        const chokes = Boolean(next.showChokepoints ?? true);
        const portsVis = Boolean(next.showPorts ?? true);
        const labels = Boolean(next.showLabels ?? true);

        if (map.getLayer(LANES_GLOW)) map.setFilter(LANES_GLOW, buildGlowFilter(tier));
        if (map.getLayer(LANES_SOLID)) map.setFilter(LANES_SOLID, buildSolidLaneFilter(tier));
        if (map.getLayer(LANES_REROUTE)) map.setFilter(LANES_REROUTE, buildRerouteFilter(tier));

        if (map.getLayer(CHOKE_RING)) {
          map.setLayoutProperty(CHOKE_RING, 'visibility', chokes ? 'visible' : 'none');
        }
        if (map.getLayer(CHOKE_DOT)) {
          map.setLayoutProperty(CHOKE_DOT, 'visibility', chokes ? 'visible' : 'none');
        }
        if (map.getLayer(CHOKE_LBL)) {
          map.setLayoutProperty(CHOKE_LBL, 'visibility', chokes && labels ? 'visible' : 'none');
        }
        if (map.getLayer(PORTS_DOT)) {
          map.setLayoutProperty(PORTS_DOT, 'visibility', portsVis ? 'visible' : 'none');
        }
        if (map.getLayer(PORTS_LBL)) {
          map.setLayoutProperty(PORTS_LBL, 'visibility', portsVis && labels ? 'visible' : 'none');
        }
      },
      cleanup() {
        cancelled = true;
        map.off('click', CHOKE_DOT, onChokeClick);
        map.off('click', PORTS_DOT, onPortClick);
        map.off('click', LANES_SOLID, onLaneClick);
        map.off('click', LANES_REROUTE, onLaneClick);
        for (const lyr of [CHOKE_DOT, PORTS_DOT, LANES_SOLID, LANES_REROUTE]) {
          map.off('mouseenter', lyr, onEnter);
          map.off('mouseleave', lyr, onLeave);
        }
        map.getCanvas().style.cursor = '';
        for (const id of [
          CHOKE_LBL,
          CHOKE_DOT,
          CHOKE_RING,
          PORTS_LBL,
          PORTS_DOT,
          LANES_REROUTE,
          LANES_SOLID,
          LANES_GLOW,
        ]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const src of [CHOKE_SRC, PORTS_SRC, LANES_SRC]) {
          if (map.getSource(src)) map.removeSource(src);
        }
      },
    };
  },
});
