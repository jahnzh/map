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

function filterFeatures(
  raw: FeatureCollection,
  regionFilter: string,
  tierFilter: string,
  kindFilter: string
): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: raw.features.filter((f) => {
      const p = f.properties ?? {};
      if (regionFilter !== 'all' && p.rg !== regionFilter) return false;
      if (tierFilter === 'tier1' && Number(p.t) !== 1) return false;
      if (kindFilter === 'roasters') {
        if (p.k !== 'Roaster & Cafe' && p.k !== 'Micro-Roaster') return false;
      } else if (kindFilter === 'bars') {
        if (p.k !== 'Specialty Coffee Bar' && p.k !== 'Roaster & Cafe') return false;
      }
      return true;
    }),
  };
}

export default defineView({
  id: 'specialty-coffee',
  category: 'coffee',
  order: 1,
  title: 'Specialty Coffee Atlas (Oslo & Nuremberg Region)',
  shortTitle: 'Specialty Coffee',
  badge: 'Verified',
  subtitle:
    'Curated & website-verified specialty coffee shops and micro-roasters — starting with Oslo & Nuremberg Region, expanding across Norway, Germany & Europe.',
  tags: ['coffee', 'roasters', 'specialty', 'oslo', 'nuremberg', 'europe'],
  source: {
    label: 'Multi-Source Specialty Curator (OSM + Website Verification + Coffee Guides)',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [10.752, 59.918], zoom: 11.8, pitch: 25 },
  },
  controls: [
    {
      id: 'region',
      type: 'select',
      label: 'Region',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Curated Regions' },
        { value: 'oslo', label: 'Oslo (Norway)' },
        { value: 'nuremberg', label: 'Nuremberg Region (Germany)' },
      ],
    },
    {
      id: 'tier',
      type: 'select',
      label: 'Specialty Tier',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'Tier 1 + Tier 2 (All Verified)' },
        { value: 'tier1', label: 'Tier 1 Only — Destination Specialty & Roasters' },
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
        { value: 'bars', label: 'Cafes & Espresso Bars (Walk-In)' },
      ],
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
    ],
  },
  bookmarks: [
    {
      label: 'Oslo — Grünerløkka & Sentrum',
      description: 'Tim Wendelboe, Supreme Roastworks, Fuglen, Kuro, Hibi, Lille Oslo, élan',
      camera: { center: [10.754, 59.919], zoom: 13.0, pitch: 30 },
    },
    {
      label: 'Oslo — St. Hanshaugen & Majorstuen',
      description: 'Java, Mocca, Mad Drop, Hernández, Hakone & Pust',
      camera: { center: [10.732, 59.926], zoom: 13.2, pitch: 30 },
    },
    {
      label: 'Oslo — Gamlebyen & East',
      description: 'Fuglen Coffee Roasters, Kiosk!, Papegøye & Kampen',
      camera: { center: [10.774, 59.909], zoom: 13.4, pitch: 30 },
    },
    {
      label: 'Nürnberg — Old Town & Gostenhof',
      description: 'Machhörndl, Bergbrand, Rösttrommel, White Bulldog, Xoco & Next Door',
      camera: { center: [11.076, 49.452], zoom: 13.0, pitch: 30 },
    },
    {
      label: 'Fürth & Erlangen',
      description: 'Fortezza, Kaffeesurium, Lapuzia, Rösttrommel Erlangen & Amir',
      camera: { center: [11.002, 49.535], zoom: 11.2, pitch: 25 },
    },
    {
      label: 'Bamberg & Franconia Roasters',
      description: 'Seven Hills, Wicked ’n’ Mellow, Rösterei M.A.G., Adesse & Schön Kaffee',
      camera: { center: [10.89, 49.89], zoom: 11.4, pitch: 25 },
    },
    {
      label: 'Europe Overview (Oslo ↔ Nuremberg)',
      description: 'Regional rollout corridor across Norway & Germany',
      camera: { center: [10.8, 54.6], zoom: 4.5, pitch: 12 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading curated & website-verified specialty coffee atlas…');
    const raw = await fetchCachedJson<FeatureCollection>(dataUrl('specialty-coffee.geojson'));
    const region = String(controls.region ?? 'all');
    const tier = String(controls.tier ?? 'all');
    const kind = String(controls.kind ?? 'all');
    const showHeat = Boolean(controls.heatmap);
    const filtered = filterFeatures(raw, region, tier, kind);

    map.addSource(SRC_ID, {
      type: 'geojson',
      data: filtered,
      cluster: true,
      clusterMaxZoom: 10,
      clusterRadius: 38,
    });

    map.addSource(HEAT_SRC_ID, {
      type: 'geojson',
      data: filtered,
    });

    map.addLayer({
      id: HEAT_ID,
      type: 'heatmap',
      source: HEAT_SRC_ID,
      layout: { visibility: showHeat ? 'visible' : 'none' },
      paint: {
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 13, 2.2],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 18, 13, 30],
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

    map.addLayer({
      id: CLUSTER_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': ['step', ['get', 'point_count'], '#f59e0b', 15, '#fb7185', 40, '#f43f5e'],
        'circle-radius': ['step', ['get', 'point_count'], 15, 15, 20, 40, 25],
        'circle-opacity': 0.9,
        'circle-stroke-color': 'rgba(255,255,255,0.8)',
        'circle-stroke-width': 1.8,
      },
    });

    map.addLayer({
      id: CLUSTER_COUNT_ID,
      type: 'symbol',
      source: SRC_ID,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 12,
      },
      paint: {
        'text-color': '#ffffff',
      },
    });

    map.addLayer({
      id: POINT_GLOW_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 't'], 1]],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 8, 12, 13, 15, 17],
        'circle-color': [
          'match',
          ['get', 'k'],
          'Roaster & Cafe', '#f59e0b',
          'Micro-Roaster', '#fb7185',
          '#38bdf8',
        ],
        'circle-opacity': 0.25,
        'circle-blur': 0.6,
      },
    });

    map.addLayer({
      id: POINT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          6, ['case', ['==', ['get', 't'], 1], 5.5, 4.0],
          12, ['case', ['==', ['get', 't'], 1], 7.5, 5.8],
          15, ['case', ['==', ['get', 't'], 1], 9.5, 7.5],
        ],
        'circle-color': [
          'match',
          ['get', 'k'],
          'Roaster & Cafe', '#f59e0b',
          'Micro-Roaster', '#fb7185',
          'Specialty Coffee Bar', '#38bdf8',
          '#34d399',
        ],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.6,
      },
    });

    map.addLayer({
      id: LABEL_ID,
      type: 'symbol',
      source: SRC_ID,
      minzoom: 11.4,
      filter: ['!', ['has', 'point_count']],
      layout: {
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
      const t2 = fc.features.length - t1;
      onStatus(`${fc.features.length} verified spots (${t1} Tier 1 · ${t2} Tier 2)`);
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
      const props: Record<string, string | number> = {
        Tier: Number(p.t) === 1 ? 'Tier 1 — Destination Specialty' : 'Tier 2 — Serves Specialty',
        Type: String(p.k ?? 'Specialty Cafe'),
      };
      if (p.ad) props['Address'] = String(p.ad);
      if (p.rb) props['Roasters'] = String(p.rb);
      if (p.nt) props['Notes'] = String(p.nt);
      if (p.sg) props['Verified Signals'] = String(p.sg);
      onSelect({
        title: String(p.n ?? 'Specialty Coffee Shop'),
        subtitle: `${p.ci ?? ''}${p.co ? `, ${p.co}` : ''}`,
        properties: props,
        citation: p.sr ? `Sources: ${p.sr}` : 'Source: Multi-Source Specialty Curator',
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
    map.on('mouseenter', CLUSTER_ID, onEnter);
    map.on('mouseleave', CLUSTER_ID, onLeave);
    map.on('mouseenter', POINT_ID, onEnter);
    map.on('mouseleave', POINT_ID, onLeave);

    return {
      update(next) {
        const nextData = filterFeatures(
          raw,
          String(next.region ?? 'all'),
          String(next.tier ?? 'all'),
          String(next.kind ?? 'all')
        );
        (map.getSource(SRC_ID) as GeoJSONSource | undefined)?.setData(nextData);
        (map.getSource(HEAT_SRC_ID) as GeoJSONSource | undefined)?.setData(nextData);
        if (map.getLayer(HEAT_ID)) {
          map.setLayoutProperty(HEAT_ID, 'visibility', next.heatmap ? 'visible' : 'none');
        }
        summarize(nextData);
      },
      cleanup() {
        map.off('click', CLUSTER_ID, onClusterClick);
        map.off('click', POINT_ID, onPointClick);
        map.off('mouseenter', CLUSTER_ID, onEnter);
        map.off('mouseleave', CLUSTER_ID, onLeave);
        map.off('mouseenter', POINT_ID, onEnter);
        map.off('mouseleave', POINT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [LABEL_ID, POINT_ID, POINT_GLOW_ID, CLUSTER_COUNT_ID, CLUSTER_ID, HEAT_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
        if (map.getSource(HEAT_SRC_ID)) map.removeSource(HEAT_SRC_ID);
      },
    };
  },
});
