import type { FeatureCollection, Point } from 'geojson';
import type { ExpressionSpecification, MapMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson, type ControlValues } from '../../lib/view-types';
import { characters, colours, makeSignal, type Station } from './signal';
import './view.css';

const id = 'a-thousand-lighthouses';
const core = id + '-core';
const halo = id + '-halo';
const credit = 'https://www.openstreetmap.org/copyright';
const motionQuery = '(prefers-reduced-motion: reduce)';
const file = id + '.geojson';
const allLights = { colour: 'all', minRange: 0 };
const world = {
  center: [-18.1475, 27.7067] as [number, number],
  get zoom() {
    const mobile = window.innerWidth <= 800;
    const diameter = Math.min(window.innerWidth - (mobile ? 32 : 380),
      mobile ? window.innerHeight * 0.64 - 200 : window.innerHeight - 160);
    return Math.max(0, Math.log2(Math.max(1, diameter) / 165));
  },
};

export default defineView({
  id,
  category: 'infrastructure',
  order: 48,
  title: 'A Thousand Lighthouses',
  shortTitle: 'Lighthouses',
  badge: 'Dec 2026 · Art',
  subtitle: 'Follow the rhythm of coastal lights. Select a station to read its signal. Phases and fades are artistic. Missing or conflicting rhythms stay steady. Unsuitable for navigation.',
  tags: ['lighthouse', 'maritime', 'coasts', 'beacons', 'night', 'seamark', 'flashes'],
  source: { label: '© OpenStreetMap contributors · ODbL', url: credit },
  stage: { essentialFlights: false, basemap: 'dark-nolabels', projection: 'globe', camera: world },
  controls: [
    { id: 'pauseMotion', type: 'toggle', label: 'Pause rotation & flashes',
      get defaultValue() { return window.matchMedia(motionQuery).matches; } },
    { id: 'rotate', type: 'toggle', label: 'Rotate at world scale', defaultValue: true },
    { id: 'colour', type: 'select', label: 'Light colour', defaultValue: 'all',
      options: [{ value: 'all', label: 'All colours' }, ...Object.keys(colours).map(value =>
        ({ value, label: value[0].toUpperCase() + value.slice(1) }))] },
    { id: 'minRange', type: 'range', label: 'Minimum nominal range', min: 0, max: 30, step: 1,
      defaultValue: 0, format: n => n ? n + ' NM' : 'All' },
  ],
  legend: {
    title: 'Larger halos · longer nominal range',
    stops: Object.entries(colours).map(([name, color]) =>
      ({ color, label: name[0].toUpperCase() + name.slice(1) })),
  },
  bookmarks: [
    { label: 'Atlantic crossing', description: 'Return to the whole globe.', camera: world, controls: allLights },
    { label: 'Cabo Vidio · Spain', description: 'A short white flash every five seconds.',
      camera: { center: [-6.243, 43.5933], zoom: 8 }, controls: allLights },
    { label: 'Bjargtangaviti · Iceland', description: 'Three flashes, then a long rest.',
      camera: { center: [-24.5316, 65.5026], zoom: 7 }, controls: allLights },
    { label: 'Cape Agulhas · South Africa', description: 'A 30 NM light on the southern cape.',
      camera: { center: [20.009, -34.8294], zoom: 7 }, controls: allLights },
    { label: 'Cape Byron · Australia', description: 'A 15-second cycle with inferred timing.',
      camera: { center: [153.6363, -28.6386], zoom: 7 }, controls: allLights },
    { label: 'Heceta Head · Oregon', description: 'One second of light, nine of darkness.',
      camera: { center: [-124.1282, 44.1374], zoom: 7 }, controls: allLights },
  ],

  async mount(map, controls, onSelect, onStatus, setControls) {
    const data = await fetchCachedJson<FeatureCollection<Point, Station>>(dataUrl(file));
    const lights = data.features.map(({ properties }, index) => ({
      target: { source: id, id: index }, signal: makeSignal(properties), previous: -1,
    }));
    map.addSource(id, { type: 'geojson', data, generateId: true });
    const colour: ExpressionSpecification = ['match', ['get', 'colour'],
      'red', colours.red, 'green', colours.green, 'yellow', colours.yellow, colours.white];
    const level: ExpressionSpecification = ['number', ['feature-state', 'level'], 0.6];
    const size: ExpressionSpecification = ['interpolate', ['linear'], ['coalesce', ['get', 'range'], 0],
      0, 4, 15, 8, 30, 12];
    map.addLayer({
      id: halo, source: id, type: 'circle',
      paint: {
        'circle-color': colour, 'circle-blur': 1,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, size, 7, ['*', 2, size]],
        'circle-opacity': ['+', 0.04, ['*', level, 0.43]],
      },
    });
    map.addLayer({
      id: core, source: id, type: 'circle',
      paint: {
        'circle-color': colour, 'circle-opacity': ['+', 0.46, ['*', level, 0.54]],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.2, 4, 2.3, 8, 4.2],
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 1, 0, 6, 0.55], 'circle-stroke-color': '#192137',
      },
    });

    let settings = controls;
    let frame = 0;
    let elapsed = 0;
    let last = 0;
    const media = window.matchMedia(motionQuery);
    const ratio = map.getPixelRatio();
    // Keep both credits clear of the globe when the viewport shrinks.
    // Leave a station or a manually zoomed camera where the visitor put it.
    let overviewZoom = world.zoom;
    function resize() {
      const next = world.zoom;
      if (next !== overviewZoom && Math.abs(map.getZoom() - overviewZoom) < 0.01) {
        map.setZoom(next);
      }
      overviewZoom = next;
    }
    // Limit fill cost on high-density phones while the globe is moving.
    if (ratio > 1.5) map.setPixelRatio(1.5);
    const banner = document.createElement('div');
    banner.className = 'light-credit glass';
    const pause = document.createElement('button');
    pause.onclick = () => setControls({ pauseMotion: !settings.pauseMotion });
    const osm = document.createElement('a');
    osm.href = credit;
    osm.textContent = '© OpenStreetMap contributors';
    const download = document.createElement('a');
    download.href = dataUrl(file);
    download.download = file;
    download.textContent = 'ODbL data ↓';
    const notice = document.createElement('div');
    notice.textContent = 'Art · Unsuitable for navigation';
    banner.append(pause, osm, ' · ', download, notice);
    map.getContainer().append(banner);

    // Quantize the fades and write only changed feature states. This lets
    // MapLibre handle clipping and picking without retiling each frame.
    function paint() {
      for (const light of lights) {
        const level = Math.round(light.signal.brightness(elapsed) * 12) / 12;
        if (level !== light.previous) {
          map.setFeatureState(light.target, { level });
          light.previous = level;
        }
      }
    }

    function tick(now: number) {
      frame = requestAnimationFrame(tick);
      if (now - last < 48) return;
      const dt = (now - last) / 1000;
      last = now;
      elapsed += dt;
      if (settings.rotate && !map.isMoving() && map.getZoom() < 2.6 && map.getProjection().type === 'globe') {
        const center = map.getCenter();
        map.setCenter([center.lng + Math.min(dt, 0.25) * 1.15, center.lat]);
      }
      paint();
    }

    function schedule() {
      cancelAnimationFrame(frame);
      pause.textContent = settings.pauseMotion ? '▶ Play' : 'Ⅱ Pause';
      if (settings.pauseMotion) map.stop();
      else if (!document.hidden) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }
    function update(next: ControlValues) {
      if (next.colour !== settings.colour || next.minRange !== settings.minRange) onSelect(null);
      settings = next;
      const minimum = Number(next.minRange);
      const filter: ExpressionSpecification = ['all',
        ['>=', ['coalesce', ['get', 'range'], 0], minimum],
        next.colour === 'all' || ['==', ['get', 'colour'], String(next.colour)]];
      for (const layer of [core, halo]) if (map.getLayer(layer)) map.setFilter(layer, filter);
      const count = data.features.filter(({ properties: p }) =>
        (p.range ?? 0) >= minimum && (next.colour === 'all' || p.colour === next.colour)).length;
      onStatus(`${count.toLocaleString('en')} of ${lights.length.toLocaleString('en')} stations · worldwide`);
      schedule();
    }
    function select({ point: { x, y } }: MapMouseEvent) {
      const hits = map.queryRenderedFeatures([[x - 8, y - 8], [x + 8, y + 8]], { layers: [core] });
      let nearest = Infinity;
      let index = -1;
      for (const hit of hits) {
        const coords = data.features[Number(hit.id)].geometry.coordinates;
        const pt = map.project([coords[0], coords[1]]);
        const d = Math.hypot(pt.x - x, pt.y - y);
        if (d < nearest) { nearest = d; index = Number(hit.id); }
      }
      if (index < 0) return onSelect(null);
      const { properties: p, geometry } = data.features[index];
      const [lng, lat] = geometry.coordinates;
      if (settings.rotate) setControls({ rotate: false });
      onSelect({
        title: p.name || 'Unnamed lighthouse',
        subtitle: `${characters[p.character]} · ${p.colour} · ${lat}°, ${lng}°`,
        properties: {
          Character: p.character + (p.group ? '(' + p.group + ')' : ''),
          Cycle: p.character === 'F' ? 'Continuous' : p.period ? p.period + ' s' : 'Unknown',
          ...(p.sequence ? { 'Light + (dark) · s': p.sequence } : {}),
          Playback: lights[index].signal.timing,
          'Nominal range': p.range ? p.range + ' NM' : 'Unknown',
          ...(p.sector_start || p.sector_end ? { 'Sector limits': (p.sector_start ?? '?') + '° → ' + (p.sector_end ?? '?') + '°' } : {}),
        },
        citation: 'Nominal range assumes 10 nautical miles of meteorological visibility. Weather, height and obstructions change the actual view. Halos show relative range only. Operation unverified.',
        url: p.sourceUrl,
        links: [{ label: 'Read the light codes', url: 'https://wiki.openstreetmap.org/wiki/Seamarks/Lights' },
          { label: 'Nominal range · IALA', url: 'https://www.iala.int/wiki/dictionary/index.php/Nominal_Range' }],
      });
    }
    const enter = () => { map.getCanvas().style.cursor = 'pointer'; };
    const leave = () => { map.getCanvas().style.cursor = ''; };
    const reduce = () => { if (media.matches) setControls({ pauseMotion: true }); };
    document.addEventListener('visibilitychange', schedule);
    media.addEventListener('change', reduce);
    map.on('resize', resize);
    map.on('click', select);
    map.on('mouseenter', core, enter);
    map.on('mouseleave', core, leave);
    paint();
    update(controls);
    return {
      update,
      cleanup() {
        cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange', schedule);
        media.removeEventListener('change', reduce);
        map.off('resize', resize);
        banner.remove();
        map.off('click', select);
        map.off('mouseenter', core, enter);
        map.off('mouseleave', core, leave);
        leave();
        for (const layer of [core, halo]) if (map.getLayer(layer)) map.removeLayer(layer);
        if (map.getSource(id)) map.removeSource(id);
        if (ratio > 1.5) map.setPixelRatio(ratio);
      },
    };
  },
});
