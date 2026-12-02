import type { FeatureCollection } from 'geojson';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SRC_ID = 'specialty-coffee-src';
const HEAT_SRC_ID = 'specialty-coffee-heat-src';
const HEAT_ID = 'specialty-coffee-heat';
const CLUSTER_ID = 'specialty-coffee-clusters';
const CLUSTER_COUNT_ID = 'specialty-coffee-cluster-count';
const POINT_GLOW_ID = 'specialty-coffee-glow';
const POINT_ID = 'specialty-coffee-points';
const LABEL_ID = 'specialty-coffee-labels';
const RAW_POINT_GLOW_ID = 'specialty-coffee-raw-glow';
const RAW_POINT_ID = 'specialty-coffee-raw-points';
const RAW_LABEL_ID = 'specialty-coffee-raw-labels';

const NORDICS = new Set(['Norway', 'Sweden', 'Denmark', 'Finland', 'Iceland']);
const DACH = new Set(['Germany', 'Switzerland', 'Austria', 'Liechtenstein']);
const UK_IE = new Set(['United Kingdom', 'Ireland']);
const WEST_EU = new Set(['France', 'Netherlands', 'Belgium', 'Luxembourg']);
const SOUTH_EU = new Set(['Italy', 'Spain', 'Portugal', 'Greece', 'Turkey', 'Cyprus', 'Malta', 'Andorra', 'San Marino']);
const EAST_EU = new Set([
  'Poland', 'Czechia', 'Slovakia', 'Hungary', 'Romania', 'Bulgaria', 'Slovenia',
  'Croatia', 'Bosnia and Herzegovina', 'Serbia', 'Montenegro', 'North Macedonia',
  'Albania', 'Kosovo', 'Estonia', 'Latvia', 'Lithuania', 'Ukraine', 'Moldova',
]);

function filterFeatures(
  raw: FeatureCollection,
  scopeFilter: string,
  tierFilter: string,
  kindFilter: string,
  showTier3: boolean
): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: raw.features.filter((f) => {
      const p = f.properties ?? {};
      const tier = Number(p.t ?? 2);
      const co = String(p.co ?? '');

      // Tier 3 regional quality chains are hidden unless toggled on
      if (tier === 3 && !showTier3) return false;
      if (tierFilter === 'tier1' && tier !== 1) return false;

      if (scopeFilter === 'europe_all' && p.gr === 'china') return false;
      if (scopeFilter === 'oslo' && p.rg !== 'oslo') return false;
      if (scopeFilter === 'nuremberg' && p.rg !== 'nuremberg') return false;
      if (scopeFilter === 'norway' && p.gr !== 'norway') return false;
      if (scopeFilter === 'germany' && p.gr !== 'germany') return false;
      if (scopeFilter === 'nordics' && !NORDICS.has(co)) return false;
      if (scopeFilter === 'dach' && !DACH.has(co)) return false;
      if (scopeFilter === 'uk_ie' && !UK_IE.has(co)) return false;
      if (scopeFilter === 'west_eu' && !WEST_EU.has(co)) return false;
      if (scopeFilter === 'south_eu' && !SOUTH_EU.has(co)) return false;
      if (scopeFilter === 'east_eu' && !EAST_EU.has(co)) return false;
      if (scopeFilter === 'china' && p.gr !== 'china') return false;

      if (kindFilter === 'roasters') {
        if (p.k !== 'Roaster & Cafe' && p.k !== 'Micro-Roaster') return false;
      } else if (kindFilter === 'bars') {
        if (p.k === 'Micro-Roaster') return false;
      }
      return true;
    }),
  };
}

export default defineView({
  id: 'specialty-coffee',
  category: 'coffee',
  order: 1,
  title: 'Specialty Coffee Atlas (Europe & China)',
  shortTitle: 'Specialty Coffee',
  badge: 'EU · CN',
  subtitle:
    'Continent-wide curated & website-verified specialty coffee shops and micro-roasters across 40 European countries (OSM + Overture Maps) & China.',
  tags: ['coffee', 'roasters', 'specialty', 'oslo', 'norway', 'nuremberg', 'germany', 'europe', 'italy', 'rome', 'france', 'spain', 'uk', 'poland', 'romania', 'china'],
  source: {
    label: 'Multi-Source Specialty Curator (QLever OSM-Planet + Overture Maps + Website Verification + Amap China)',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [11.5, 50.5], zoom: 4.0, pitch: 14 },
  },
  controls: [
    {
      id: 'scope',
      type: 'select',
      label: 'Region / Country',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Regions (Full Europe + China)' },
        { value: 'europe_all', label: 'All of Europe (40+ Countries)' },
        { value: 'nordics', label: 'Nordics (NO · SE · DK · FI · IS)' },
        { value: 'oslo', label: 'Oslo (Norway)' },
        { value: 'norway', label: 'All of Norway' },
        { value: 'dach', label: 'DACH (DE · CH · AT)' },
        { value: 'nuremberg', label: 'Nuremberg Region (DE)' },
        { value: 'germany', label: 'All of Germany' },
        { value: 'uk_ie', label: 'UK & Ireland' },
        { value: 'west_eu', label: 'Western Europe (FR · NL · BE · LU)' },
        { value: 'south_eu', label: 'Southern Europe (IT · ES · PT · GR · TR)' },
        { value: 'east_eu', label: 'Central, Eastern Europe, Baltics & Balkans' },
        { value: 'china', label: 'China (Amap + Flagships)' },
      ],
    },
    {
      id: 'tier',
      type: 'select',
      label: 'Specialty Tier',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'Tier 1 + Tier 2 (All Specialty)' },
        { value: 'tier1', label: 'Tier 1 Only — Destination & Micro-Roasters' },
      ],
    },
    {
      id: 'kind',
      type: 'select',
      label: 'Venue Type',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Venues' },
        { value: 'roasters', label: 'Micro-Roasters & Roaster-Cafes' },
        { value: 'bars', label: 'Walk-In Cafes & Espresso Bars' },
      ],
    },
    {
      id: 'clusters',
      type: 'toggle',
      label: 'Cluster Nearby Points (Bubbles)',
      defaultValue: true,
    },
    {
      id: 'showTier3',
      type: 'toggle',
      label: 'Show Tier 3 Regional Chains (Kaffebrenneriet, Åpent Bakeri, Dromedar…)',
      defaultValue: false,
    },
    {
      id: 'heatmap',
      type: 'toggle',
      label: 'Specialty Density Heatmap',
      defaultValue: false,
    },
  ],
  legend: {
    title: 'Tier & Venue Type',
    stops: [
      { color: '#f59e0b', label: 'Tier 1 · Roaster & Cafe' },
      { color: '#fb7185', label: 'Tier 1 · Micro-Roaster' },
      { color: '#38bdf8', label: 'Tier 1 · Specialty Coffee Bar' },
      { color: '#34d399', label: 'Tier 2 · Serves Specialty' },
      { color: '#94a3b8', label: 'Tier 3 · Regional Quality Chain (toggle)' },
    ],
  },
  bookmarks: [
    {
      label: 'Full Europe Overview',
      description: '10,100+ verified specialty cafes & micro-roasters across 41 European countries',
      camera: { center: [11.5, 50.5], zoom: 4.0, pitch: 14 },
    },
    {
      label: 'Oslo — Grünerløkka & Sentrum',
      description: 'Tim Wendelboe, Supreme Roastworks, Fuglen, Kuro, Hibi, Lille Oslo, Stockfleths',
      camera: { center: [10.752, 59.918], zoom: 12.6, pitch: 28 },
    },
    {
      label: 'All of Norway',
      description: 'Oslo, Bergen, Trondheim, Stavanger, Ålesund, Kristiansand & Tromsø',
      camera: { center: [10.2, 62.1], zoom: 4.9, pitch: 15 },
    },
    {
      label: 'Nürnberg · Fürth · Erlangen · Bamberg',
      description: 'Machhörndl, Bergbrand, Rösttrommel, White Bulldog, Espressolab & Franconian roasters',
      camera: { center: [11.02, 49.52], zoom: 10.2, pitch: 25 },
    },
    {
      label: 'Berlin Specialty Scene',
      description: 'The Barn, Bonanza, Five Elephant, 19grams, Röststätte & micro-roasters',
      camera: { center: [13.405, 52.515], zoom: 11.6, pitch: 25 },
    },
    {
      label: 'Paris & France',
      description: 'Terres de Café, Kawa, Belleville Brûlerie, Ten Belles, Mokxa & regional torréfacteurs',
      camera: { center: [2.352, 48.862], zoom: 11.8, pitch: 25 },
    },
    {
      label: 'London & UK',
      description: 'WatchHouse, Monmouth, Ozone, Rosslyn, Prufrock, Origin & UK roasters',
      camera: { center: [-0.118, 51.515], zoom: 11.6, pitch: 25 },
    },
    {
      label: 'Milan, Rome & Italy',
      description: 'Orsonero, Cafezal, Nowhere, Ditta Artigianale, Faro & artisan torrefazioni',
      camera: { center: [11.2, 43.8], zoom: 5.5, pitch: 18 },
    },
    {
      label: 'Spain & Portugal (Iberia)',
      description: 'Nomad, Three Marks, Toma, Hola, Fábrica, 7g Roaster & Iberian micro-roasters',
      camera: { center: [-3.5, 40.4], zoom: 5.4, pitch: 15 },
    },
    {
      label: 'Central & Eastern Europe',
      description: 'Prague, Brno, Warsaw, Kraków, Budapest, Bucharest, Cluj & Vienna',
      camera: { center: [19.5, 48.5], zoom: 5.0, pitch: 15 },
    },
    {
      label: 'Copenhagen & Nordics',
      description: 'Coffee Collective, La Cabra, Prolog, April, Drop Coffee & Kaffa Helsinki',
      camera: { center: [12.568, 55.676], zoom: 11.8, pitch: 25 },
    },
    {
      label: 'Shanghai — Former French Concession',
      description: 'O.P.S., MQ Coffee, Cafe del Volcán, Rumors & Black Sheep Espresso',
      camera: { center: [121.456, 31.213], zoom: 12.6, pitch: 28 },
    },
    {
      label: 'China & Yunnan Origin Overview',
      description: 'Shanghai, Beijing, Chengdu, Hangzhou & Pu’er (Yunnan)',
      camera: { center: [111.5, 31.5], zoom: 4.1, pitch: 12 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading European Specialty Coffee Atlas…');
    const raw = await fetchCachedJson<FeatureCollection>(dataUrl('specialty-coffee.geojson'));

    const applyFilter = (c: typeof controls) =>
      filterFeatures(
        raw,
        String(c.scope ?? 'all'),
        String(c.tier ?? 'all'),
        String(c.kind ?? 'all'),
        Boolean(c.showTier3)
      );

    const filtered = applyFilter(controls);

    map.addSource(SRC_ID, {
      type: 'geojson',
      data: filtered,
      cluster: true,
      clusterMaxZoom: 11,
      clusterRadius: 34,
    });

    map.addSource(HEAT_SRC_ID, {
      type: 'geojson',
      data: filtered,
    });

    map.addLayer({
      id: HEAT_ID,
      type: 'heatmap',
      source: HEAT_SRC_ID,
      layout: { visibility: controls.heatmap ? 'visible' : 'none' },
      paint: {
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.85, 12, 2.2],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 14, 12, 28],
        'heatmap-opacity': 0.72,
        'heatmap-color': [
          'interpolate',
          ['linear'],
          ['heatmap-density'],
          0, 'rgba(0,0,0,0)',
          0.25, '#78350f',
          0.5, '#d97706',
          0.75, '#fb923c',
          1, '#fef08a',
        ],
      },
    });

    const showClusters = controls.clusters !== false;
    const clusterVis = showClusters ? 'visible' : 'none';
    const rawVis = showClusters ? 'none' : 'visible';

    map.addLayer({
      id: CLUSTER_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['has', 'point_count'],
      layout: { visibility: clusterVis },
      paint: {
        'circle-color': ['step', ['get', 'point_count'], '#f59e0b', 25, '#fb7185', 100, '#f43f5e'],
        'circle-radius': ['step', ['get', 'point_count'], 13, 25, 18, 100, 23],
        'circle-opacity': 0.9,
        'circle-stroke-color': 'rgba(255,255,255,0.8)',
        'circle-stroke-width': 1.6,
      },
    });

    map.addLayer({
      id: CLUSTER_COUNT_ID,
      type: 'symbol',
      source: SRC_ID,
      filter: ['has', 'point_count'],
      layout: {
        visibility: clusterVis,
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 11.5,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': 'rgba(9, 13, 22, 0.8)',
        'text-halo-width': 1.2,
      },
    });

    map.addLayer({
      id: POINT_GLOW_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 't'], 1]],
      layout: { visibility: clusterVis },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 7, 12, 13, 15, 17],
        'circle-color': [
          'match',
          ['get', 'k'],
          'Roaster & Cafe', '#f59e0b',
          'Micro-Roaster', '#fb7185',
          '#38bdf8',
        ],
        'circle-opacity': 0.24,
        'circle-blur': 0.6,
      },
    });

    map.addLayer({
      id: POINT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['!', ['has', 'point_count']],
      layout: { visibility: clusterVis },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          5, ['match', ['get', 't'], 1, 5.0, 2, 3.8, 3.0],
          12, ['match', ['get', 't'], 1, 7.5, 2, 5.8, 4.6],
          15, ['match', ['get', 't'], 1, 9.5, 2, 7.5, 6.0],
        ],
        'circle-color': [
          'match',
          ['get', 'k'],
          'Roaster & Cafe', '#f59e0b',
          'Micro-Roaster', '#fb7185',
          'Specialty Coffee Bar', '#38bdf8',
          'Serves Specialty', '#34d399',
          '#94a3b8',
        ],
        'circle-opacity': ['case', ['==', ['get', 't'], 3], 0.72, 0.95],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': ['case', ['==', ['get', 't'], 3], 1.0, 1.5],
      },
    });

    map.addLayer({
      id: LABEL_ID,
      type: 'symbol',
      source: SRC_ID,
      minzoom: 11.8,
      filter: ['!', ['has', 'point_count']],
      layout: {
        visibility: clusterVis,
        'text-field': ['get', 'n'],
        'text-size': 11,
        'text-offset': [0, 1.25],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#fef3c7',
        'text-halo-color': '#090d16',
        'text-halo-width': 1.5,
      },
    });

    // Unclustered individual point layers (shown when "Cluster Nearby Points (Bubbles)" is toggled off)
    map.addLayer({
      id: RAW_POINT_GLOW_ID,
      type: 'circle',
      source: HEAT_SRC_ID,
      filter: ['==', ['get', 't'], 1],
      layout: { visibility: rawVis },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 4, 8, 7, 12, 13, 15, 17],
        'circle-color': [
          'match',
          ['get', 'k'],
          'Roaster & Cafe', '#f59e0b',
          'Micro-Roaster', '#fb7185',
          '#38bdf8',
        ],
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.14, 10, 0.24],
        'circle-blur': 0.6,
      },
    });

    map.addLayer({
      id: RAW_POINT_ID,
      type: 'circle',
      source: HEAT_SRC_ID,
      layout: { visibility: rawVis },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          3, ['match', ['get', 't'], 1, 2.3, 2, 1.8, 1.4],
          7, ['match', ['get', 't'], 1, 4.0, 2, 3.1, 2.4],
          12, ['match', ['get', 't'], 1, 7.5, 2, 5.8, 4.6],
          15, ['match', ['get', 't'], 1, 9.5, 2, 7.5, 6.0],
        ],
        'circle-color': [
          'match',
          ['get', 'k'],
          'Roaster & Cafe', '#f59e0b',
          'Micro-Roaster', '#fb7185',
          'Specialty Coffee Bar', '#38bdf8',
          'Serves Specialty', '#34d399',
          '#94a3b8',
        ],
        'circle-opacity': ['case', ['==', ['get', 't'], 3], 0.72, 0.92],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 0.3, 8, 0.8, 12, 1.4],
      },
    });

    map.addLayer({
      id: RAW_LABEL_ID,
      type: 'symbol',
      source: HEAT_SRC_ID,
      minzoom: 11.8,
      layout: {
        visibility: rawVis,
        'text-field': ['get', 'n'],
        'text-size': 11,
        'text-offset': [0, 1.25],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#fef3c7',
        'text-halo-color': '#090d16',
        'text-halo-width': 1.5,
      },
    });

    const summarize = (fc: FeatureCollection) => {
      const t1 = fc.features.filter((f) => Number(f.properties?.t) === 1).length;
      const t2 = fc.features.filter((f) => Number(f.properties?.t) === 2).length;
      const t3 = fc.features.filter((f) => Number(f.properties?.t) === 3).length;
      const t3Str = t3 > 0 ? ` · ${t3.toLocaleString()} T3 chains` : '';
      onStatus(`${fc.features.length.toLocaleString()} spots shown (${t1.toLocaleString()} T1 · ${t2.toLocaleString()} T2${t3Str})`);
    };
    summarize(filtered);

    const onClusterClick = async (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f || f.geometry.type !== 'Point') return;
      const clusterId = f.properties?.cluster_id;
      const src = map.getSource(SRC_ID) as GeoJSONSource;
      try {
        const zoom = await src.getClusterExpansionZoom(clusterId);
        map.easeTo({
          center: f.geometry.coordinates as [number, number],
          zoom: Math.min(zoom + 1, 14),
          duration: 700,
        });
      } catch {
        // ignore
      }
    };

    const onPointClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const tier = Number(p.t ?? 2);
      const tierLabel =
        tier === 1
          ? 'Tier 1 — Destination Specialty'
          : tier === 2
            ? 'Tier 2 — Independent Serving Specialty'
            : 'Tier 3 — Regional Quality Chain';
      const props: Record<string, string | number> = {
        Tier: tierLabel,
        Type: String(p.k ?? 'Specialty Cafe'),
      };
      if (p.br) props['Brand'] = String(p.br);
      if (p.rt) props['Rating'] = `${p.rt} ★ (Amap)`;
      if (p.ad) props['Address'] = String(p.ad);
      if (p.rb) props['Roasters'] = String(p.rb);
      if (p.nt) props['Notes'] = String(p.nt);
      if (p.sg) props['Verified Signals'] = String(p.sg);
      onSelect({
        title: String(p.n ?? 'Specialty Coffee Shop'),
        subtitle: `${p.ci ?? ''}${p.co ? `, ${p.co}` : ''}`,
        properties: props,
        citation: p.sr ? `Sources: ${p.sr}` : 'Source: European Specialty Curator',
        url: typeof p.w === 'string' && p.w ? p.w : undefined,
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
    map.on('click', RAW_POINT_ID, onPointClick);
    map.on('mouseenter', CLUSTER_ID, onEnter);
    map.on('mouseleave', CLUSTER_ID, onLeave);
    map.on('mouseenter', POINT_ID, onEnter);
    map.on('mouseleave', POINT_ID, onLeave);
    map.on('mouseenter', RAW_POINT_ID, onEnter);
    map.on('mouseleave', RAW_POINT_ID, onLeave);

    return {
      update(next) {
        const nextData = applyFilter(next);
        (map.getSource(SRC_ID) as GeoJSONSource | undefined)?.setData(nextData);
        (map.getSource(HEAT_SRC_ID) as GeoJSONSource | undefined)?.setData(nextData);
        if (map.getLayer(HEAT_ID)) {
          map.setLayoutProperty(HEAT_ID, 'visibility', next.heatmap ? 'visible' : 'none');
        }
        const useClusters = next.clusters !== false;
        const cVis = useClusters ? 'visible' : 'none';
        const rVis = useClusters ? 'none' : 'visible';
        for (const id of [CLUSTER_ID, CLUSTER_COUNT_ID, POINT_GLOW_ID, POINT_ID, LABEL_ID]) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', cVis);
        }
        for (const id of [RAW_POINT_GLOW_ID, RAW_POINT_ID, RAW_LABEL_ID]) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', rVis);
        }
        summarize(nextData);
      },
      cleanup() {
        map.off('click', CLUSTER_ID, onClusterClick);
        map.off('click', POINT_ID, onPointClick);
        map.off('click', RAW_POINT_ID, onPointClick);
        map.off('mouseenter', CLUSTER_ID, onEnter);
        map.off('mouseleave', CLUSTER_ID, onLeave);
        map.off('mouseenter', POINT_ID, onEnter);
        map.off('mouseleave', POINT_ID, onLeave);
        map.off('mouseenter', RAW_POINT_ID, onEnter);
        map.off('mouseleave', RAW_POINT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [
          RAW_LABEL_ID, RAW_POINT_ID, RAW_POINT_GLOW_ID,
          LABEL_ID, POINT_ID, POINT_GLOW_ID, CLUSTER_COUNT_ID, CLUSTER_ID, HEAT_ID,
        ]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
        if (map.getSource(HEAT_SRC_ID)) map.removeSource(HEAT_SRC_ID);
      },
    };
  },
});
