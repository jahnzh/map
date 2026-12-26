import type { Feature, LineString, Point } from 'geojson';
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
import { defineView, type ControlValues } from '../../lib/view-types';
import { ControlPanel } from './ControlPanel';
import { connected, dateLabel, dayOf, frame, lastDay, leg, loadTracks } from './tracks';

const name = 'invisible-ocean';
const history = name + '-history';
const live = name + '-cursor';
const lines = name + '-legs';
const dots = name + '-fixes';
const active = name + '-partial';
const ring = name + '-ring';
const heads = name + '-heads';
const layers = [heads, ring, active, dots, lines];
const cyan = '#58dce3';
const gold = '#ffbf63';
const white = '#ffffff';
const ink = '#062133';
const start = 461;

export default defineView({
  id: name, order: 47, category: 'earth',
  title: 'The Invisible Ocean', shortTitle: 'Invisible Ocean', badge: '2021–22',
  subtitle: 'Follow 21 Argo floats. Pick a dot to sample the water column. Dashed links estimate travel between fixes. The underwater path is unknown.',
  tags: ['oceanography', 'salinity', 'temperature', 'Argo', 'profiling floats', 'depth', 'drift'],
  source: { label: 'Argo GDAC · SEANOE · CC BY 4.0', url: 'https://doi.org/10.17882/42182' },
  stage: { essentialFlights: false, basemap: 'dark-nolabels', projection: 'globe', camera: { center: [-56, 39], zoom: 3.1 } },
  ControlPanel,
  controls: [
    { type: 'range', id: 'day', label: 'UTC day', min: 0, max: lastDay, step: 1, defaultValue: start, format: dateLabel },
    { type: 'toggle', id: 'playing', label: 'Play', defaultValue: false },
    { type: 'select', id: 'wmo', label: 'Float', defaultValue: '4903280', options: [] },
  ],
  legend: {
    title: 'Surface positions',
    stops: [
      { color: cyan, label: 'Observed fixes · larger on the day' },
      { color: gold, label: 'Interpolated position · dashed travel' },
      { color: white, label: 'Selected float · ring and brighter trail' },
    ],
  },
  bookmarks: [
    { label: 'North Atlantic loops', description: 'Compare warm surface water with the deep Atlantic.',
      camera: { center: [-63.5944, 37.3397], zoom: 5 }, controls: { wmo: '4903280', day: start, playing: false } },
    { label: 'Equatorial Atlantic', description: 'Look for a sharp temperature drop near the surface.',
      camera: { center: [-12.9055, 0.0104], zoom: 4.5 }, controls: { wmo: '3901984', day: 460, playing: false } },
    { label: 'Across the dateline', description: 'Step back one fix to cross 180° in the Pacific.',
      camera: { center: [178.661, 0.595], zoom: 5 }, controls: { wmo: '5906176', day: 624, playing: false } },
    { label: 'South of Australia', description: 'A cooler profile on a long eastward journey.',
      camera: { center: [153.784, -51.584], zoom: 4 }, controls: { wmo: '5906286', day: 469, playing: false } },
  ],
  async mount(map, controls, onSelect, onStatus, setControls) {
    onStatus('Loading Argo profiles…');
    const tracks = await loadTracks();
    onStatus('');
    const features: Feature<LineString | Point>[] = [];
    for (const { wmo, fixes } of tracks) {
      fixes.forEach((fix, i) => {
        const properties = { wmo, day: dayOf(fix) };
        features.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: fix.xy } });
        const prev = fixes[i - 1];
        if (prev && connected(prev, fix)) {
          for (const coordinates of leg(prev.xy, fix.xy)) {
            features.push({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
          }
        }
      });
    }
    map.addSource(history, { type: 'geojson', data: { type: 'FeatureCollection', features } });
    map.addSource(live, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: lines, source: history, type: 'line', paint: {
      'line-dasharray': [2, 2], 'line-width': 2, 'line-color': gold,
    } });
    map.addLayer({ id: dots, source: history, type: 'circle', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 2.3, 6, 3.8],
      'circle-color': cyan, 'circle-stroke-width': 0.6, 'circle-stroke-color': ink,
    } });
    map.addLayer({ id: active, source: live, type: 'line', filter: ['==', '$type', 'LineString'],
      paint: { 'line-dasharray': [2, 2], 'line-color': gold, 'line-width': 2 } });
    map.addLayer({ id: ring, source: live, type: 'circle', filter: ['==', 'selected', true], paint: {
      'circle-radius': 12, 'circle-color': ink, 'circle-stroke-color': white, 'circle-stroke-width': 2,
    } });
    map.addLayer({ id: heads, source: live, type: 'circle', filter: ['==', '$type', 'Point'], paint: {
      'circle-radius': 6, 'circle-stroke-width': 1.6, 'circle-stroke-color': ink,
      'circle-color': ['case', ['get', 'estimated'], gold, cyan],
    } });

    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let timer: number | undefined;
    let current: ControlValues | undefined;
    function update(values: ControlValues) {
      const day = Number(values.day);
      const wmo = String(values.wmo);
      if (current?.playing !== values.playing) {
        window.clearInterval(timer);
        if (values.playing) {
          timer = window.setInterval(() => {
            if (document.hidden) return;
            const next = Math.min(lastDay, Number(current?.day) + (motion.matches ? 10 : 2));
            setControls({ day: next, playing: next < lastDay });
          }, motion.matches ? 1000 : 140);
        }
      }
      if (current?.wmo !== wmo) {
        map.setPaintProperty(lines, 'line-opacity', ['case', ['==', ['get', 'wmo'], wmo], 1, 0.8]);
        map.setPaintProperty(dots, 'circle-opacity', ['case', ['==', ['get', 'wmo'], wmo], 1, 0.8]);
      }
      const unchanged = current?.day === day && current?.wmo === wmo;
      current = values;
      if (unchanged) return;
      map.setFilter(lines, ['all', ['==', '$type', 'LineString'], ['<=', 'day', day]]);
      map.setFilter(dots, ['all', ['==', '$type', 'Point'], ['<=', 'day', day]]);
      const markers: Feature<Point | LineString>[] = [];
      for (const track of tracks) {
        const { xy, part, prev, state } = frame(track, day);
        const selected = track.wmo === wmo;
        if (xy) markers.push({ type: 'Feature', geometry: { type: 'Point', coordinates: xy },
          properties: { wmo: track.wmo, selected, estimated: !!part } });
        for (const coordinates of part ?? []) markers.push({ type: 'Feature',
          geometry: { type: 'LineString', coordinates }, properties: {} });
        if (selected) {
          onSelect({
            title: 'Argo ' + wmo, subtitle: dateLabel(day) + ' · ' + state,
            properties: prev ? {
              'Profile UTC': prev.date.replace('T', ' ').slice(0, 16),
              'Cycle': prev.cycle,
              'Fix (lon, lat)': prev.xy.join(', '),
              'Paired levels': prev.samples.length,
            } : { 'Profile': 'No earlier fix in sample' },
            citation: 'Argo GDAC · delayed ascents · adjusted QC 1 · subsampled. Links stop at skipped cycles or gaps over 15 days.',
            url: track.sourceUrl,
            links: [
              { label: 'Reading Argo profiles', url: 'https://argo.ucsd.edu/data/how-to-use-argo-files/' },
              { label: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
            ],
          });
        }
      }
      map.getSource<GeoJSONSource>(live)?.setData({ type: 'FeatureCollection', features: markers });
    }
    function click({ point: { x, y } }: MapMouseEvent) {
      const hits = map.queryRenderedFeatures([[x - 7, y - 7], [x + 7, y + 7]], { layers: [heads, dots] });
      // Give the visible head priority over old fixes under its disk.
      const hit = hits.find(f => f.layer.id === heads && distance(f) <= 7)
        ?? hits.sort((a, b) => distance(a) - distance(b))[0];
      function distance(f: typeof hits[number]) {
        const p = map.project((f.geometry as Point).coordinates as [number, number]);
        return Math.hypot(p.x - x, p.y - y);
      }
      if (!hit || !current) return;
      const day = hit.properties.day ?? current.day;
      if (hit.properties.wmo === current.wmo && day === current.day) {
        // A repeat click should reopen a dismissed inspector.
        const values = current;
        current = undefined;
        update(values);
      }
      setControls({ wmo: hit.properties.wmo, day, playing: false });
    }
    const pause = () => setControls({ playing: false });
    motion.addEventListener('change', pause);
    map.on('click', click);
    update(controls);
    return { update, cleanup() {
      window.clearInterval(timer);
      motion.removeEventListener('change', pause);
      map.off('click', click);
      for (const id of layers) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of [live, history]) if (map.getSource(id)) map.removeSource(id);
    } };
  },
});
