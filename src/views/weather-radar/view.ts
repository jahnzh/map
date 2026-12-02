import { defineView } from '../../lib/view-types';

interface RainViewerResponse {
  host: string;
  radar: {
    past: { time: number; path: string }[];
    nowcast?: { time: number; path: string }[];
  };
}

const SRC_ID = 'rainviewer-radar-src';
const LAYER_ID = 'rainviewer-radar-layer';

export default defineView({
  id: 'weather-radar',
  category: 'earth',
  order: 9,
  title: 'Live Global Weather Radar (RainViewer)',
  shortTitle: 'Weather Radar',
  badge: 'Live Radar',
  subtitle:
    'Real-time global precipitation radar composite streamed from RainViewer across the last 2 hours.',
  tags: ['weather', 'rain', 'storms', 'radar', 'live'],
  source: {
    label: 'RainViewer Global Weather Radar API',
    url: 'https://www.rainviewer.com/',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [-40, 38], zoom: 2.3, pitch: 10 },
  },
  controls: [
    {
      id: 'frameOffset',
      type: 'range',
      label: 'Radar Time Frame (Past → Latest)',
      min: 0,
      max: 11,
      step: 1,
      defaultValue: 11,
      format: (v) => (v === 11 ? 'Latest Live Frame' : `-${(11 - v) * 10} min`),
    },
    {
      id: 'opacity',
      type: 'range',
      label: 'Radar Opacity',
      min: 0.2,
      max: 1.0,
      step: 0.05,
      defaultValue: 0.78,
      format: (v) => `${Math.round(v * 100)}%`,
    },
  ],
  legend: {
    title: 'Precipitation Intensity',
    gradient: 'linear-gradient(90deg, #38bdf8, #22c55e, #facc15, #f97316, #ef4444, #d946ef)',
    stops: [
      { color: '#38bdf8', label: 'Light Rain' },
      { color: '#facc15', label: 'Moderate' },
      { color: '#ef4444', label: 'Heavy Storm' },
    ],
  },
  bookmarks: [
    {
      label: 'North America Weather',
      description: 'Live continental precipitation & storm fronts across US/Canada',
      camera: { center: [-96, 39], zoom: 3.8, pitch: 12 },
    },
    {
      label: 'Western Europe & UK',
      description: 'Atlantic low-pressure systems sweeping across Europe',
      camera: { center: [4, 50], zoom: 4.3, pitch: 12 },
    },
    {
      label: 'East Asia & Japan',
      description: 'Pacific moisture plumes & monsoon fronts',
      camera: { center: [134, 34], zoom: 4.4, pitch: 12 },
    },
  ],
  async mount(map, controls, _onSelect, onStatus) {
    onStatus('Fetching latest RainViewer radar timestamps…');
    let frames: { time: number; path: string }[] = [];
    let host = 'https://tilecache.rainviewer.com';
    try {
      const res = await fetch('https://api.rainviewer.com/public/weather-maps.json');
      const json = (await res.json()) as RainViewerResponse;
      host = json.host || host;
      frames = json.radar?.past ?? [];
    } catch {
      onStatus('Unable to reach RainViewer API');
    }

    let activeFrameIdx = -1;

    const applyFrame = (offset: number, opacity: number) => {
      if (frames.length === 0) return;
      const clamped = Math.max(0, Math.min(frames.length - 1, Math.round((offset / 11) * (frames.length - 1))));
      if (clamped !== activeFrameIdx) {
        activeFrameIdx = clamped;
        const frame = frames[clamped];
        const tileUrl = `${host}${frame.path}/256/{z}/{x}/{y}/6/1_1.png`;
        if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);

        map.addSource(SRC_ID, {
          type: 'raster',
          tiles: [tileUrl],
          tileSize: 256,
          maxzoom: 7,
          attribution: 'Weather Radar © RainViewer',
        });
        map.addLayer({
          id: LAYER_ID,
          type: 'raster',
          source: SRC_ID,
          paint: { 'raster-opacity': opacity },
        });
        const ts = new Date(frame.time * 1000).toUTCString();
        onStatus(`Live Radar Frame: ${ts}`);
      } else if (map.getLayer(LAYER_ID)) {
        map.setPaintProperty(LAYER_ID, 'raster-opacity', opacity);
      }
    };

    applyFrame(Number(controls.frameOffset ?? 11), Number(controls.opacity ?? 0.78));

    return {
      update(next) {
        applyFrame(Number(next.frameOffset ?? 11), Number(next.opacity ?? 0.78));
      },
      cleanup() {
        if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
