import type { FeatureCollection } from 'geojson';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

type GibsLayerKey = 'aod' | 'uvai' | 'co';

interface GibsLayerSpec {
  id: GibsLayerKey;
  label: string;
  gibsId: string;
  tms: string;
  maxzoom: number;
  description: string;
  sourceId: string;
  layerId: string;
}

const STATIONS_SRC_ID = 'aq-stations-src';
const STATIONS_GLOW_LAYER_ID = 'aq-stations-glow';
const STATIONS_DOT_LAYER_ID = 'aq-stations-dot';
const STATIONS_LABEL_LAYER_ID = 'aq-stations-label';

const GIBS_LAYERS: Record<GibsLayerKey, GibsLayerSpec> = {
  aod: {
    id: 'aod',
    label: 'Aerosol Optical Depth (MODIS)',
    gibsId: 'MODIS_Combined_Value_Added_AOD',
    tms: 'GoogleMapsCompatible_Level6',
    maxzoom: 6,
    description: 'Combined Terra/Aqua MODIS atmospheric aerosol optical thickness',
    sourceId: 'gibs-aod-src',
    layerId: 'gibs-aod-layer',
  },
  uvai: {
    id: 'uvai',
    label: 'UV Aerosol Index (Dust & Smoke)',
    gibsId: 'OMI_Aerosol_Index',
    tms: 'GoogleMapsCompatible_Level6',
    maxzoom: 6,
    description: 'Aura OMI UV Aerosol Index highlighting absorbing desert dust & wildfire smoke',
    sourceId: 'gibs-uvai-src',
    layerId: 'gibs-uvai-layer',
  },
  co: {
    id: 'co',
    label: 'Carbon Monoxide (AIRS 500 hPa)',
    gibsId: 'AIRS_L2_Carbon_Monoxide_500hPa_Volume_Mixing_Ratio_Day',
    tms: 'GoogleMapsCompatible_Level6',
    maxzoom: 6,
    description: 'Aqua AIRS mid-tropospheric carbon monoxide plumes from combustion & fires',
    sourceId: 'gibs-co-src',
    layerId: 'gibs-co-layer',
  },
};

function recentGibsDate(daysAgo = 3): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function gibsTileUrl(spec: GibsLayerSpec, dateStr: string): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${spec.gibsId}/default/${dateStr}/${spec.tms}/{z}/{y}/{x}.png`;
}

function usAqiCategory(aqi: number): string {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for Sensitive Groups';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very Unhealthy';
  return 'Hazardous';
}

interface LiveOpenMeteoAq {
  current?: {
    time?: string;
    pm2_5?: number;
    pm10?: number;
    european_aqi?: number;
    us_aqi?: number;
    dust?: number;
    carbon_monoxide?: number;
  };
}

async function fetchLiveCityAirQuality(lat: number, lon: number): Promise<LiveOpenMeteoAq | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const url =
      `https://air-quality-api.open-meteo.com/v1/air-quality` +
      `?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
      `&current=pm2_5,pm10,european_aqi,us_aqi,dust,carbon_monoxide`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as LiveOpenMeteoAq;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export default defineView({
  id: 'air-quality-plumes',
  category: 'earth',
  order: 19,
  title: 'Global Air Quality & Aerosol Plumes',
  shortTitle: 'Air Quality & Plumes',
  badge: 'NASA GIBS',
  subtitle:
    'NASA EOSDIS satellite aerosol optical depth, UV dust/smoke index, and carbon monoxide plumes paired with global city PM2.5 and live Open-Meteo AQI.',
  tags: ['earth', 'atmosphere', 'air-quality', 'aerosols', 'dust', 'smoke', 'nasa'],
  source: {
    label: 'NASA EOSDIS GIBS (MODIS / OMI / AIRS) + Open-Meteo Air Quality',
    url: 'https://earthdata.nasa.gov/eosdis/science-system-description/eosdis-components/gibs',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [22, 22], zoom: 2.1, pitch: 12 },
  },
  controls: [
    {
      id: 'gibsLayer',
      type: 'select',
      label: 'NASA Satellite Plume',
      defaultValue: 'aod',
      options: [
        { value: 'aod', label: 'Aerosol Optical Depth' },
        { value: 'uvai', label: 'UV Aerosol Index (Dust & Smoke)' },
        { value: 'co', label: 'Carbon Monoxide' },
      ],
    },
    {
      id: 'rasterOpacity',
      type: 'range',
      label: 'Plume Layer Opacity',
      min: 0.1,
      max: 1.0,
      step: 0.05,
      defaultValue: 0.72,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      id: 'showStations',
      type: 'toggle',
      label: 'Global Monitoring Cities',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Surface PM2.5 (µg/m³) & Aerosol Plumes',
    gradient: 'linear-gradient(90deg, #22c55e, #eab308, #f97316, #ef4444, #a855f7)',
    stops: [
      { color: '#22c55e', label: 'Good (0–12 µg/m³)' },
      { color: '#eab308', label: 'Moderate (12–35)' },
      { color: '#f97316', label: 'Elevated (35–55)' },
      { color: '#ef4444', label: 'Unhealthy (55–100)' },
      { color: '#a855f7', label: 'Severe Haze / Dust (100+)' },
    ],
  },
  bookmarks: [
    {
      label: 'Saharan Dust Plume (Atlantic)',
      description: 'Trade-wind mineral dust sweeping from the Bodélé Depression across West Africa & the Atlantic',
      camera: { center: [-16, 17], zoom: 3.3, pitch: 15 },
    },
    {
      label: 'Indo-Gangetic Plain Haze',
      description: 'Persistent particulate & winter inversion haze trapped against the Himalayan front',
      camera: { center: [80, 26.5], zoom: 4.5, pitch: 18 },
    },
    {
      label: 'East Asia Industrial Corridor',
      description: 'North China Plain, Yangtze Delta, and Korean Peninsula atmospheric aerosol corridor',
      camera: { center: [116, 34.5], zoom: 4.0, pitch: 16 },
    },
    {
      label: 'Boreal / Amazon Smoke Belt',
      description: 'Tropical biomass burning and continental smoke transport across the Amazon basin',
      camera: { center: [-60, -9], zoom: 3.6, pitch: 15 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    let disposed = false;
    let activeClickSeq = 0;

    const dateStr = recentGibsDate(3);
    const activeGibs = (String(controls.gibsLayer ?? 'aod') as GibsLayerKey) in GIBS_LAYERS
      ? (String(controls.gibsLayer ?? 'aod') as GibsLayerKey)
      : 'aod';
    const opacity = Number(controls.rasterOpacity ?? 0.72);
    const showStations = Boolean(controls.showStations ?? true);

    onStatus(`Loading NASA GIBS atmospheric imagery (${dateStr}) + global monitoring cities…`);

    const stations = await fetchCachedJson<FeatureCollection>(
      dataUrl('air-quality-stations.geojson')
    ).catch((): FeatureCollection => ({ type: 'FeatureCollection', features: [] }));

    if (disposed) {
      return { cleanup() {} };
    }

    // Add all 3 verified NASA GIBS WMTS raster layers; toggle visibility cleanly on switch
    for (const spec of Object.values(GIBS_LAYERS)) {
      map.addSource(spec.sourceId, {
        type: 'raster',
        tiles: [gibsTileUrl(spec, dateStr)],
        tileSize: 256,
        maxzoom: spec.maxzoom,
        attribution: `NASA EOSDIS GIBS — ${spec.label}`,
      });

      map.addLayer({
        id: spec.layerId,
        type: 'raster',
        source: spec.sourceId,
        layout: {
          visibility: spec.id === activeGibs ? 'visible' : 'none',
        },
        paint: {
          'raster-opacity': opacity,
        },
      });
    }

    map.addSource(STATIONS_SRC_ID, { type: 'geojson', data: stations });

    const stationVis = showStations ? 'visible' : 'none';

    map.addLayer({
      id: STATIONS_GLOW_LAYER_ID,
      type: 'circle',
      source: STATIONS_SRC_ID,
      layout: { visibility: stationVis },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'pm25'], 10],
          0,
          7,
          35,
          12,
          80,
          19,
          150,
          26,
        ],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'pm25'], 10],
          0,
          '#22c55e',
          15,
          '#eab308',
          40,
          '#f97316',
          75,
          '#ef4444',
          120,
          '#a855f7',
        ],
        'circle-opacity': 0.28,
        'circle-blur': 0.75,
      },
    });

    map.addLayer({
      id: STATIONS_DOT_LAYER_ID,
      type: 'circle',
      source: STATIONS_SRC_ID,
      layout: { visibility: stationVis },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'pm25'], 10],
          0,
          3.8,
          35,
          5.8,
          80,
          8.2,
          150,
          11,
        ],
        'circle-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'pm25'], 10],
          0,
          '#22c55e',
          15,
          '#eab308',
          40,
          '#f97316',
          75,
          '#ef4444',
          120,
          '#a855f7',
        ],
        'circle-opacity': 0.94,
        'circle-stroke-color': 'rgba(255,255,255,0.8)',
        'circle-stroke-width': 1,
      },
    });

    map.addLayer({
      id: STATIONS_LABEL_LAYER_ID,
      type: 'symbol',
      source: STATIONS_SRC_ID,
      minzoom: 3.3,
      layout: {
        visibility: stationVis,
        'text-field': ['get', 'city'],
        'text-font': ['Open Sans Regular', 'Noto Sans Regular'],
        'text-size': 10.5,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#f1f5f9',
        'text-halo-color': 'rgba(2, 6, 23, 0.9)',
        'text-halo-width': 1.3,
      },
    });

    const updateStatus = (layerKey: GibsLayerKey) => {
      const spec = GIBS_LAYERS[layerKey];
      onStatus(
        `NASA GIBS ${spec.label} (${dateStr}) + ${stations.features.length} monitoring cities (click city for live Open-Meteo AQI)`
      );
    };
    updateStatus(activeGibs);

    const handleClick = (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties || f.geometry.type !== 'Point') return;
      const p = f.properties;
      const [lon, lat] = f.geometry.coordinates;
      const seq = ++activeClickSeq;

      const city = String(p.city ?? 'Monitoring Station');
      const country = String(p.country ?? '');
      const region = String(p.region ?? '');
      const sourceType = String(p.sourceType ?? 'Urban PM2.5');
      const snapPm25 = Number(p.pm25 ?? 0);
      const snapPm10 = Number(p.pm10 ?? 0);
      const snapEaqi = Number(p.eaqi ?? 0);
      const snapUsaqi = Number(p.usaqi ?? 0);
      const snapDust = Number(p.dust ?? 0);
      const observedAt = String(p.observedAt ?? dateStr);

      const isClimatology = observedAt.toLowerCase().includes('climatology');
      const snapshotLabel = isClimatology
        ? `${observedAt} (climatology fallback)`
        : `${observedAt} (bundled Open-Meteo snapshot)`;

      onSelect({
        title: `${city}, ${country}`,
        subtitle: `${region} • Dominant regime: ${sourceType}`,
        properties: {
          'PM2.5': `${snapPm25.toFixed(1)} µg/m³`,
          'PM10': `${snapPm10.toFixed(1)} µg/m³`,
          'US AQI': `${snapUsaqi} (${usAqiCategory(snapUsaqi)})`,
          'European AQI': `${snapEaqi}`,
          'Surface Dust': `${snapDust.toFixed(1)} µg/m³`,
          Observation: `${snapshotLabel} — refreshing live…`,
        },
        citation: isClimatology
          ? 'Source: Climatology fallback baseline + NASA EOSDIS GIBS (live Open-Meteo pending)'
          : 'Source: Bundled Open-Meteo snapshot + NASA EOSDIS GIBS (live refresh pending)',
        url: 'https://open-meteo.com/en/docs/air-quality-api',
      });

      // Live refresh for the clicked city
      void fetchLiveCityAirQuality(lat, lon).then((live) => {
        if (disposed || seq !== activeClickSeq) return;
        if (!live?.current) {
          onSelect({
            title: `${city}, ${country}`,
            subtitle: `${region} • Dominant regime: ${sourceType}`,
            properties: {
              'PM2.5': `${snapPm25.toFixed(1)} µg/m³`,
              'PM10': `${snapPm10.toFixed(1)} µg/m³`,
              'US AQI': `${snapUsaqi} (${usAqiCategory(snapUsaqi)})`,
              'European AQI': `${snapEaqi}`,
              'Surface Dust': `${snapDust.toFixed(1)} µg/m³`,
              Observation: `${snapshotLabel} — live refresh unavailable`,
            },
            citation: isClimatology
              ? 'Source: Climatology fallback baseline + NASA EOSDIS GIBS (live Open-Meteo unavailable)'
              : 'Source: Bundled Open-Meteo snapshot + NASA EOSDIS GIBS (live refresh unavailable)',
            url: 'https://open-meteo.com/en/docs/air-quality-api',
          });
          return;
        }
        const c = live.current;
        const pm25 = typeof c.pm2_5 === 'number' ? c.pm2_5 : snapPm25;
        const pm10 = typeof c.pm10 === 'number' ? c.pm10 : snapPm10;
        const eaqi = typeof c.european_aqi === 'number' ? Math.round(c.european_aqi) : snapEaqi;
        const usaqi = typeof c.us_aqi === 'number' ? Math.round(c.us_aqi) : snapUsaqi;
        const dust = typeof c.dust === 'number' ? c.dust : snapDust;
        const coStr =
          typeof c.carbon_monoxide === 'number' ? `${Math.round(c.carbon_monoxide)} µg/m³` : 'N/A';

        // Update matching station in local GeoJSON source so its dot color stays fresh
        for (const feat of stations.features) {
          if (feat.properties && feat.properties.city === city && feat.properties.country === country) {
            feat.properties.pm25 = Math.round(pm25 * 10) / 10;
            feat.properties.pm10 = Math.round(pm10 * 10) / 10;
            feat.properties.eaqi = eaqi;
            feat.properties.usaqi = usaqi;
            feat.properties.dust = Math.round(dust * 10) / 10;
            feat.properties.observedAt = c.time ?? observedAt;
          }
        }
        const src = map.getSource(STATIONS_SRC_ID) as GeoJSONSource | undefined;
        if (src) src.setData(stations);

        onSelect({
          title: `${city}, ${country}`,
          subtitle: `${region} • Dominant regime: ${sourceType}`,
          properties: {
            'PM2.5': `${pm25.toFixed(1)} µg/m³`,
            'PM10': `${pm10.toFixed(1)} µg/m³`,
            'US AQI': `${usaqi} (${usAqiCategory(usaqi)})`,
            'European AQI': `${eaqi}`,
            'Surface Dust': `${dust.toFixed(1)} µg/m³`,
            'Carbon Monoxide': coStr,
            'Live Observation': `${c.time ?? 'Now'} UTC`,
          },
          citation: 'Source: Live Open-Meteo Air Quality API + NASA GIBS',
          url: 'https://open-meteo.com/en/docs/air-quality-api',
        });
      });
    };

    const handleEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', STATIONS_DOT_LAYER_ID, handleClick);
    map.on('mouseenter', STATIONS_DOT_LAYER_ID, handleEnter);
    map.on('mouseleave', STATIONS_DOT_LAYER_ID, handleLeave);

    return {
      update(next) {
        const key = (String(next.gibsLayer ?? 'aod') as GibsLayerKey) in GIBS_LAYERS
          ? (String(next.gibsLayer ?? 'aod') as GibsLayerKey)
          : 'aod';
        const nextOpacity = Number(next.rasterOpacity ?? 0.72);
        const nextStations = Boolean(next.showStations ?? true);

        for (const spec of Object.values(GIBS_LAYERS)) {
          if (map.getLayer(spec.layerId)) {
            map.setLayoutProperty(
              spec.layerId,
              'visibility',
              spec.id === key ? 'visible' : 'none'
            );
            map.setPaintProperty(spec.layerId, 'raster-opacity', nextOpacity);
          }
        }

        const vis = nextStations ? 'visible' : 'none';
        for (const id of [
          STATIONS_GLOW_LAYER_ID,
          STATIONS_DOT_LAYER_ID,
          STATIONS_LABEL_LAYER_ID,
        ]) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
        }

        updateStatus(key);
      },
      cleanup() {
        disposed = true;
        map.off('click', STATIONS_DOT_LAYER_ID, handleClick);
        map.off('mouseenter', STATIONS_DOT_LAYER_ID, handleEnter);
        map.off('mouseleave', STATIONS_DOT_LAYER_ID, handleLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [
          STATIONS_LABEL_LAYER_ID,
          STATIONS_DOT_LAYER_ID,
          STATIONS_GLOW_LAYER_ID,
        ]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(STATIONS_SRC_ID)) map.removeSource(STATIONS_SRC_ID);
        for (const spec of Object.values(GIBS_LAYERS)) {
          if (map.getLayer(spec.layerId)) map.removeLayer(spec.layerId);
          if (map.getSource(spec.sourceId)) map.removeSource(spec.sourceId);
        }
      },
    };
  },
});
