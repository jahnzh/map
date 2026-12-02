import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { dataUrl, defineView, fetchCachedJson } from '../../lib/view-types';

const VOLC_SRC = 'gvp-volcanoes-src';
const WRECK_SRC = 'historic-shipwrecks-src';

const VOLC_LAND_GLOW = 'gvp-land-glow';
const VOLC_LAND_PTS = 'gvp-land-pts';
const VOLC_SUB_GLOW = 'gvp-sub-glow';
const VOLC_SUB_PTS = 'gvp-sub-pts';
const WRECK_RING = 'shipwrecks-ring';
const WRECK_PTS = 'shipwrecks-pts';

function landVolcanoFilter(volcanoType: string): FilterSpecification {
  const base: FilterSpecification = ['!=', ['get', 'sub'], true];
  if (volcanoType === 'all') return base;
  if (volcanoType === 'Submarine') return ['==', ['get', 'cat'], '__none__'];
  return ['all', base, ['==', ['get', 'cat'], volcanoType]];
}

function subVolcanoFilter(volcanoType: string): FilterSpecification {
  const base: FilterSpecification = ['==', ['get', 'sub'], true];
  if (volcanoType === 'all' || volcanoType === 'Submarine') return base;
  return ['==', ['get', 'cat'], '__none__'];
}

function formatWreckYear(y: number): string {
  if (y < 0) return `c. ${Math.abs(y)} BCE`;
  return `${y} CE`;
}

export default defineView({
  id: 'volcanoes-shipwrecks',
  category: 'earth',
  order: 23,
  title: 'Volcanoes, Seamounts & Historic Shipwrecks',
  shortTitle: 'Volcanoes & Wrecks',
  badge: 'Seafloor',
  subtitle:
    'Explore seafloor trenches and mid-ocean ridges through 1,500+ Smithsonian Holocene & submarine volcanoes alongside 55 legendary shipwrecks from antiquity to the abyssal plains.',
  tags: ['volcanoes', 'seamounts', 'shipwrecks', 'bathymetry', 'ocean', 'geology'],
  source: {
    label: 'Smithsonian Global Volcanism Program (GVP) + Maritime Heritage Archives',
    url: 'https://volcano.si.edu/',
  },
  stage: {
    basemap: 'ocean-bathymetry',
    projection: 'globe',
    terrain: false,
    camera: { center: [-28, 34], zoom: 2.3, pitch: 12 },
  },
  controls: [
    {
      id: 'showVolcanoes',
      type: 'toggle',
      label: 'Terrestrial Volcanoes',
      defaultValue: true,
    },
    {
      id: 'showSubmarine',
      type: 'toggle',
      label: 'Submarine Seamounts & Vents',
      defaultValue: true,
    },
    {
      id: 'showShipwrecks',
      type: 'toggle',
      label: 'Historic Shipwrecks',
      defaultValue: true,
    },
    {
      id: 'volcanoType',
      type: 'select',
      label: 'Volcano Type Filter',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Volcano Types' },
        { value: 'Stratovolcano', label: 'Stratovolcano' },
        { value: 'Shield', label: 'Shield' },
        { value: 'Caldera', label: 'Caldera' },
        { value: 'Submarine', label: 'Submarine' },
      ],
    },
  ],
  legend: {
    title: 'Volcanic & Maritime Features',
    stops: [
      { color: '#ea580c', label: 'Terrestrial Volcano (Holocene)' },
      { color: '#c026d3', label: 'Submarine Volcano / Seamount' },
      { color: '#eab308', label: 'Historic Shipwreck' },
    ],
  },
  bookmarks: [
    {
      label: 'North Atlantic (Titanic & Bismarck)',
      description: 'Abyssal wrecks along the Grand Banks, Celtic Sea, and Denmark Strait',
      camera: { center: [-31.0, 46.5], zoom: 3.4, pitch: 14 },
    },
    {
      label: 'Weddell Sea (Endurance)',
      description: 'Shackleton’s 1915 barquentine resting 3,008 m beneath Antarctic pack ice',
      camera: { center: [-52.4, -67.5], zoom: 4.2, pitch: 18 },
    },
    {
      label: 'Ring of Fire & Mariana Arc',
      description: 'Submarine volcanic arcs, abyssal trenches, and deep WWII Philippine Trench wrecks',
      camera: { center: [137.0, 21.0], zoom: 3.8, pitch: 16 },
    },
    {
      label: 'Iceland & Mid-Atlantic Ridge',
      description: 'Divergent rift volcanoes, Surtsey, Reykjanes, and HMS Hood in the Denmark Strait',
      camera: { center: [-22.0, 64.0], zoom: 4.8, pitch: 18 },
    },
    {
      label: 'Mediterranean Antiquity Wrecks',
      description: 'Bronze Age Uluburun, Antikythera Mechanism wreck, Santorini & Campi Flegrei',
      camera: { center: [22.0, 37.5], zoom: 5.0, pitch: 18 },
    },
  ],
  async mount(map, controls, onSelect, onStatus) {
    onStatus('Loading Smithsonian GVP volcanoes & historic shipwrecks…');

    const [volcanoes, shipwrecks] = await Promise.all([
      fetchCachedJson<FeatureCollection>(dataUrl('volcanoes.geojson')),
      fetchCachedJson<FeatureCollection>(dataUrl('shipwrecks.geojson')),
    ]);

    map.addSource(VOLC_SRC, { type: 'geojson', data: volcanoes });
    map.addSource(WRECK_SRC, { type: 'geojson', data: shipwrecks });

    const showLand = Boolean(controls.showVolcanoes ?? true);
    const showSub = Boolean(controls.showSubmarine ?? true);
    const showWrecks = Boolean(controls.showShipwrecks ?? true);
    const vType = String(controls.volcanoType ?? 'all');

    map.addLayer({
      id: VOLC_LAND_GLOW,
      type: 'circle',
      source: VOLC_SRC,
      filter: landVolcanoFilter(vType),
      layout: { visibility: showLand ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 6.5, 6, 13],
        'circle-color': '#f97316',
        'circle-opacity': 0.28,
        'circle-blur': 0.75,
      },
    });

    map.addLayer({
      id: VOLC_LAND_PTS,
      type: 'circle',
      source: VOLC_SRC,
      filter: landVolcanoFilter(vType),
      layout: { visibility: showLand ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 3.0, 6, 5.5, 10, 8.0],
        'circle-color': [
          'match',
          ['get', 'cat'],
          'Caldera', '#dc2626',
          'Shield', '#f97316',
          'Stratovolcano', '#ea580c',
          '#fb923c',
        ],
        'circle-opacity': 0.92,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 0.85,
      },
    });

    map.addLayer({
      id: VOLC_SUB_GLOW,
      type: 'circle',
      source: VOLC_SRC,
      filter: subVolcanoFilter(vType),
      layout: { visibility: showSub ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 8.5, 6, 16],
        'circle-color': '#d946ef',
        'circle-opacity': 0.34,
        'circle-blur': 0.75,
      },
    });

    map.addLayer({
      id: VOLC_SUB_PTS,
      type: 'circle',
      source: VOLC_SRC,
      filter: subVolcanoFilter(vType),
      layout: { visibility: showSub ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 3.8, 6, 6.8, 10, 9.5],
        'circle-color': '#c026d3',
        'circle-opacity': 0.95,
        'circle-stroke-color': '#fdf4ff',
        'circle-stroke-width': 1.1,
      },
    });

    map.addLayer({
      id: WRECK_RING,
      type: 'circle',
      source: WRECK_SRC,
      layout: { visibility: showWrecks ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 7.5, 6, 12.5, 10, 16],
        'circle-color': 'rgba(250, 204, 21, 0.24)',
        'circle-stroke-color': '#facc15',
        'circle-stroke-width': 1.4,
      },
    });

    map.addLayer({
      id: WRECK_PTS,
      type: 'circle',
      source: WRECK_SRC,
      layout: { visibility: showWrecks ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 4.2, 6, 6.8, 10, 9.0],
        'circle-color': '#eab308',
        'circle-opacity': 0.98,
        'circle-stroke-color': '#1e293b',
        'circle-stroke-width': 1.4,
      },
    });

    const subCount = volcanoes.features.filter((f) => f.properties?.sub === true).length;
    onStatus(
      `${volcanoes.features.length.toLocaleString()} GVP volcanoes (${subCount} submarine) + ${shipwrecks.features.length} historic shipwrecks loaded`
    );

    const handleWreckClick = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: String(p.name ?? 'Historic Shipwreck'),
        subtitle: `Sunk ${formatWreckYear(Number(p.year ?? 0))} · ${p.region ?? ''}`,
        properties: {
          'Year Sunk': formatWreckYear(Number(p.year ?? 0)),
          'Seafloor Depth': `${Number(p.depthM ?? 0).toLocaleString()} m`,
          Cause: String(p.cause ?? 'Unknown'),
          Region: String(p.region ?? 'Ocean'),
          History: String(p.story ?? ''),
        },
        citation: `Source: ${String(p.citation ?? 'Maritime Heritage Archives')}`,
      });
    };

    const handleVolcanoClick = (e: MapLayerMouseEvent) => {
      const wreckHits = map.queryRenderedFeatures(e.point, { layers: [WRECK_PTS] });
      if (wreckHits.length > 0) return;
      const p = e.features?.[0]?.properties;
      if (!p) return;
      const isSub = p.sub === true || p.sub === 'true';
      const elev = Number(p.elevM ?? 0);
      onSelect({
        title: String(p.name ?? 'Volcano'),
        subtitle: `${isSub ? 'Submarine Volcano' : String(p.type ?? 'Volcano')} · ${p.country ?? ''}`,
        properties: {
          'Volcano Type': String(p.type ?? 'Unknown'),
          'Summit Elevation': `${elev >= 0 ? '+' : ''}${elev.toLocaleString()} m`,
          'Last Eruption': String(p.lastEruption ?? 'Holocene'),
          'Tectonic Setting': String(p.tectonic ?? 'Unknown'),
          Region: String(p.region || p.country || 'Unknown'),
        },
        citation: 'Source: Smithsonian Institution Global Volcanism Program (GVP)',
        url: 'https://volcano.si.edu/',
      });
    };

    const handleEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', WRECK_PTS, handleWreckClick);
    map.on('click', VOLC_SUB_PTS, handleVolcanoClick);
    map.on('click', VOLC_LAND_PTS, handleVolcanoClick);

    for (const lyr of [WRECK_PTS, VOLC_SUB_PTS, VOLC_LAND_PTS]) {
      map.on('mouseenter', lyr, handleEnter);
      map.on('mouseleave', lyr, handleLeave);
    }

    return {
      update(next) {
        const nextLand = Boolean(next.showVolcanoes ?? true);
        const nextSub = Boolean(next.showSubmarine ?? true);
        const nextWrecks = Boolean(next.showShipwrecks ?? true);
        const nextType = String(next.volcanoType ?? 'all');

        for (const id of [VOLC_LAND_GLOW, VOLC_LAND_PTS]) {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', nextLand ? 'visible' : 'none');
            map.setFilter(id, landVolcanoFilter(nextType));
          }
        }
        for (const id of [VOLC_SUB_GLOW, VOLC_SUB_PTS]) {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', nextSub ? 'visible' : 'none');
            map.setFilter(id, subVolcanoFilter(nextType));
          }
        }
        for (const id of [WRECK_RING, WRECK_PTS]) {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', nextWrecks ? 'visible' : 'none');
          }
        }
      },
      cleanup() {
        map.off('click', WRECK_PTS, handleWreckClick);
        map.off('click', VOLC_SUB_PTS, handleVolcanoClick);
        map.off('click', VOLC_LAND_PTS, handleVolcanoClick);
        for (const lyr of [WRECK_PTS, VOLC_SUB_PTS, VOLC_LAND_PTS]) {
          map.off('mouseenter', lyr, handleEnter);
          map.off('mouseleave', lyr, handleLeave);
        }
        map.getCanvas().style.cursor = '';
        for (const id of [WRECK_PTS, WRECK_RING, VOLC_SUB_PTS, VOLC_SUB_GLOW, VOLC_LAND_PTS, VOLC_LAND_GLOW]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(WRECK_SRC)) map.removeSource(WRECK_SRC);
        if (map.getSource(VOLC_SRC)) map.removeSource(VOLC_SRC);
      },
    };
  },
});
