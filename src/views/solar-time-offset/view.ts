import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const SOLAR_SRC = 'solar-offset-src';
const SOLAR_FILL = 'solar-offset-fill';
const TZ_SRC = 'timezones-simple-src';
const TZ_LINE = 'timezones-simple-line';

function formatLon(lon: number): string {
  const dir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lon).toFixed(2)}° ${dir}`;
}

function formatOffsetLabel(offsetMin: number): string {
  if (Math.abs(offsetMin) <= 3) return `${offsetMin >= 0 ? '+' : ''}${offsetMin} min (aligned with sun)`;
  if (offsetMin > 0) return `+${offsetMin} min ahead of sun (clock fast · late sunset)`;
  return `${offsetMin} min behind sun (clock slow · early sunrise)`;
}

function explainSolarAnomaly(
  lon: number,
  lat: number,
  zone: number,
  tzName: string,
  offsetMin: number
): string {
  if (zone === 8 && lon >= 73 && lon <= 108 && lat >= 22 && lat <= 50) {
    return 'China unified five geographic time zones into a single Beijing Standard Time (UTC+8) in 1949. In western Xinjiang, civil clocks run nearly 3 hours ahead of the sun, pushing solar noon past 2:45 PM.';
  }
  if (zone === 1 && lon >= -10 && lon <= 5 && lat >= 35 && lat <= 52) {
    return 'Spain, France, and the Benelux lie geographically in UTC±0 (and UTC-1 in Galicia), yet observe Central European Time (UTC+1) since World War II—pushing Spanish solar noon past 1:30 PM.';
  }
  if (zone === -3 && lon >= -74 && lon <= -53 && lat <= -21 && lat >= -56) {
    return 'Argentina sits geographically inside UTC-4 / UTC-5 but permanently observes UTC-3, giving cities across the country late sunrises and solar noons past 1:00 PM.';
  }
  if (zone === 0 && lon >= -25 && lon <= -13 && lat >= 63 && lat <= 67) {
    return 'Iceland lies near 15°–24°W (natural UTC-1 / UTC-2) but permanently observes UTC±0 year-round to stay aligned with Western European markets.';
  }
  if (zone === -9 && lon <= -141 && lat >= 51) {
    return 'In 1983 Alaska consolidated four time zones into one Alaska Standard Time (UTC-9), putting western coastal towns up to two hours ahead of true solar time.';
  }
  if (zone === 5.5 && lon >= 68 && lon <= 98 && lat >= 6 && lat <= 36) {
    return 'India spans nearly 30° of longitude on one half-hour zone (IST, UTC+5:30) centered on 82.5°E, so western Gujarat runs ahead of the sun while northeastern Assam runs nearly an hour behind.';
  }
  if (zone === 3 && lon >= 26 && lon <= 45 && lat >= 36 && lat <= 42) {
    return 'Turkey permanently adopted UTC+3 in 2016; western cities like Istanbul and İzmir lie near 27°–29°E (natural UTC+2), running over an hour ahead of solar time.';
  }

  const stdMeridian = zone * 15;
  const diffDeg = Math.abs(lon - stdMeridian);
  const side = lon < stdMeridian ? 'west' : 'east';
  const dirText =
    offsetMin >= 0
      ? 'ahead of mean solar time (later sunrises and sunsets)'
      : 'behind mean solar time (earlier sunrises and sunsets)';
  return `The standard meridian for ${tzName} is ${formatLon(stdMeridian)}. At ${formatLon(lon)}, this strip sits ${diffDeg.toFixed(1)}° ${side} of that meridian (4 minutes per degree), so civil clocks run ${Math.abs(offsetMin)} min ${dirText}.`;
}

function buildOffsetFilter(minAbsOffset: number): FilterSpecification {
  if (minAbsOffset <= 0) return ['has', 'off'];
  return ['>=', ['get', 'abs'], minAbsOffset];
}

export default defineView({
  id: 'solar-time-offset',
  category: 'society',
  order: 30,
  title: 'Solar Time vs. Civil Clock Offset',
  shortTitle: 'Solar Time Offset',
  badge: 'Clock vs Sun',
  subtitle:
    'Longitude-resolved discrepancy between political time zones and true mean solar noon—revealing where clocks run up to 3 hours fast or over an hour slow.',
  tags: ['timezones', 'astronomy', 'sun', 'geography', 'politics', 'clock'],
  source: {
    label: 'Natural Earth 10m Time Zones + Solar Meridian Model',
    url: 'https://www.naturalearthdata.com/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [52.0, 32.0], zoom: 2.1, pitch: 8 },
  },
  controls: [
    {
      id: 'minAbsOffset',
      type: 'range',
      label: 'Min Discrepancy (minutes)',
      min: 0,
      max: 120,
      step: 15,
      defaultValue: 0,
      format: (v) => (v === 0 ? 'All (≥ 0m)' : `≥ ${Math.round(v)} min`),
    },
    {
      id: 'showBoundaries',
      type: 'toggle',
      label: 'Political Timezone Borders',
      defaultValue: true,
    },
    {
      id: 'opacity',
      type: 'range',
      label: 'Overlay Opacity',
      min: 0.2,
      max: 0.95,
      step: 0.05,
      defaultValue: 0.78,
      format: (v) => `${Math.round(v * 100)}%`,
    },
  ],
  legend: {
    title: 'Civil Clock Minus Mean Solar Time',
    gradient:
      'linear-gradient(90deg, #1d4ed8 0%, #38bdf8 22%, #e2e8f0 36%, #facc15 52%, #f97316 68%, #ef4444 84%, #881337 100%)',
    stops: [
      { color: '#1d4ed8', label: '-60m+ Behind Sun (Early Sunrise)' },
      { color: '#e2e8f0', label: '0m Aligned (Solar Noon ≈ 12:00)' },
      { color: '#f97316', label: '+60m Ahead of Sun (Late Sunset)' },
      { color: '#881337', label: '+150–180m Extreme (Xinjiang ~15:00 Noon)' },
    ],
  },
  bookmarks: [
    {
      label: 'Xinjiang & Western China (+3h!)',
      description: 'Single Beijing UTC+8 zone pushes Kashgar solar noon to ~3:00 PM (+176 min)',
      camera: { center: [86.0, 38.5], zoom: 3.8, pitch: 12 },
    },
    {
      label: 'Spain & Western France (CET Anomaly)',
      description: 'Galicia sits at 8.5°W on UTC+1—over 90 minutes ahead of the sun',
      camera: { center: [-2.0, 43.0], zoom: 4.8, pitch: 14 },
    },
    {
      label: 'Argentina & South America',
      description: 'Permanent UTC-3 shifts Argentina and western Patagonia +60 to +90 min fast',
      camera: { center: [-65.5, -34.5], zoom: 3.6, pitch: 12 },
    },
    {
      label: 'Iceland & North Atlantic',
      description: 'Permanent UTC±0 at 22°W leaves Reykjavík ~88 minutes ahead of solar noon',
      camera: { center: [-18.5, 64.5], zoom: 4.8, pitch: 14 },
    },
    {
      label: 'Global Overview',
      description: 'Compare political timezone bends against pure 15° longitude bands worldwide',
      camera: { center: [30.0, 22.0], zoom: 1.7, pitch: 5 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading longitude-resolved solar time offsets & timezone boundaries…');
    const [solarData, tzData] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('solar-time-offset.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('timezones-simple.geojson')),
    ]);

    map.addSource(SOLAR_SRC, { type: 'geojson', data: solarData });
    map.addSource(TZ_SRC, { type: 'geojson', data: tzData });

    const initMinAbs = Number(controls.minAbsOffset ?? 0);
    const initShowBorders = Boolean(controls.showBoundaries ?? true);
    const initOpacity = Number(controls.opacity ?? 0.78);

    map.addLayer({
      id: SOLAR_FILL,
      type: 'fill',
      source: SOLAR_SRC,
      filter: buildOffsetFilter(initMinAbs),
      paint: {
        'fill-color': [
          'interpolate',
          ['linear'],
          ['get', 'off'],
          -90, '#1d4ed8',
          -60, '#3b82f6',
          -30, '#38bdf8',
          0, '#e2e8f0',
          30, '#facc15',
          60, '#f97316',
          100, '#ef4444',
          145, '#be123c',
          180, '#881337',
        ],
        'fill-opacity': initOpacity,
        'fill-outline-color': 'rgba(0,0,0,0)',
      },
    });

    map.addLayer({
      id: TZ_LINE,
      type: 'line',
      source: TZ_SRC,
      layout: {
        visibility: initShowBorders ? 'visible' : 'none',
      },
      paint: {
        'line-color': 'rgba(248, 250, 252, 0.38)',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.7, 5, 1.3],
        'line-dasharray': [2, 2],
      },
    });

    const updateStatus = (minAbs: number) => {
      if (minAbs <= 0) {
        onStatus(
          `${solarData.features.length.toLocaleString()} solar longitude bands · click anywhere on land to compute exact solar noon`
        );
      } else {
        const count = solarData.features.filter(
          (f) => Number(f.properties?.abs ?? 0) >= minAbs
        ).length;
        onStatus(
          `${count.toLocaleString()} bands with ≥ ${minAbs} min solar discrepancy · click to inspect`
        );
      }
    };
    updateStatus(initMinAbs);

    const onClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const zone = Number(p.z ?? 0);
      const tzName = String(p.tz ?? 'UTC±0');
      const clickLon = e.lngLat.lng;
      const clickLat = e.lngLat.lat;
      // Compute exact offset at clicked longitude for precision
      let exactOffset = Math.round(zone * 60 - clickLon * 4);
      while (exactOffset > 720) exactOffset -= 1440;
      while (exactOffset <= -720) exactOffset += 1440;
      const totalMins = (((12 * 60 + exactOffset) % 1440) + 1440) % 1440;
      const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
      const mm = String(totalMins % 60).padStart(2, '0');
      const solarNoonStr = `${hh}:${mm}`;

      onSelect({
        title: `${tzName} · Solar Noon at ${solarNoonStr}`,
        subtitle: formatOffsetLabel(exactOffset),
        properties: {
          'Civil Timezone': tzName,
          'Mean Longitude': formatLon(clickLon),
          'Solar Noon (Clock Time)': `${solarNoonStr} local time`,
          'Offset from Sun': `${exactOffset >= 0 ? '+' : ''}${exactOffset} min ${exactOffset >= 0 ? 'ahead' : 'behind'}`,
          'Why This Happens': explainSolarAnomaly(clickLon, clickLat, zone, tzName, exactOffset),
        },
        citation: 'Calculated from Natural Earth Time Zones: offset = UTC×60 − lon×4',
      });
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', SOLAR_FILL, onClick);
    map.on('mouseenter', SOLAR_FILL, onEnter);
    map.on('mouseleave', SOLAR_FILL, onLeave);

    return {
      update(next) {
        const minAbs = Number(next.minAbsOffset ?? 0);
        const showBorders = Boolean(next.showBoundaries ?? true);
        const opacity = Number(next.opacity ?? 0.78);
        if (map.getLayer(SOLAR_FILL)) {
          map.setFilter(SOLAR_FILL, buildOffsetFilter(minAbs));
          map.setPaintProperty(SOLAR_FILL, 'fill-opacity', opacity);
        }
        if (map.getLayer(TZ_LINE)) {
          map.setLayoutProperty(TZ_LINE, 'visibility', showBorders ? 'visible' : 'none');
        }
        updateStatus(minAbs);
      },
      cleanup() {
        map.off('click', SOLAR_FILL, onClick);
        map.off('mouseenter', SOLAR_FILL, onEnter);
        map.off('mouseleave', SOLAR_FILL, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [TZ_LINE, SOLAR_FILL]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        for (const src of [TZ_SRC, SOLAR_SRC]) {
          if (map.getSource(src)) map.removeSource(src);
        }
      },
    };
  },
});
