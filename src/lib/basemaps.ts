import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';

export type BasemapId =
  | 'dark-minimal'
  | 'dark-nolabels'
  | 'light-minimal'
  | 'osm-detail'
  | 'satellite'
  | 'ocean-bathymetry';

export interface BasemapPreset {
  id: BasemapId;
  label: string;
  description: string;
  theme: 'dark' | 'light';
  style: string | StyleSpecification;
}

const SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'esri-imagery': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 18,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
  },
  layers: [
    {
      id: 'esri-imagery-layer',
      type: 'raster',
      source: 'esri-imagery',
    },
  ],
};

const OCEAN_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'esri-ocean': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 13,
      attribution: 'Ocean Bathymetry © Esri, GEBCO, NOAA, Garmin',
    },
  },
  layers: [
    {
      id: 'esri-ocean-layer',
      type: 'raster',
      source: 'esri-ocean',
    },
  ],
};

export const BASEMAPS: Record<BasemapId, BasemapPreset> = {
  'dark-minimal': {
    id: 'dark-minimal',
    label: 'Dark Minimal',
    description: 'Full-resolution coastlines, borders & roads with minimal labels and zero POI clutter',
    theme: 'dark',
    style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  },
  'dark-nolabels': {
    id: 'dark-nolabels',
    label: 'Dark (No Labels)',
    description: 'Pure high-res dark geography without text so your data layers take center stage',
    theme: 'dark',
    style: 'https://basemaps.cartocdn.com/gl/dark-matter-nolabels-gl-style/style.json',
  },
  'light-minimal': {
    id: 'light-minimal',
    label: 'Clean Light',
    description: 'Editorial Positron style — crisp Google-Maps resolution with muted, uncluttered cartography',
    theme: 'light',
    style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  },
  'osm-detail': {
    id: 'osm-detail',
    label: 'Full Vector OSM',
    description: 'OpenFreeMap Liberty with street-level labels and 3D buildings (for detail comparison)',
    theme: 'light',
    style: 'https://tiles.openfreemap.org/styles/liberty',
  },
  satellite: {
    id: 'satellite',
    label: 'Satellite',
    description: 'High-resolution global satellite imagery draped onto the 3D globe & terrain',
    theme: 'dark',
    style: SATELLITE_STYLE,
  },
  'ocean-bathymetry': {
    id: 'ocean-bathymetry',
    label: 'Ocean Bathymetry',
    description: 'GEBCO / Esri seafloor trenches, mid-ocean ridges & elevation relief',
    theme: 'light',
    style: OCEAN_STYLE,
  },
};

export const BASEMAP_LIST = Object.values(BASEMAPS);

/**
 * True when the map shows a dark raster basemap, which today is the satellite photograph.
 * Its ground has every colour in it, so a thin line or a faint tint needs more weight there
 * than on flat vector ground. A view is not told which basemap it is mounted on, so the
 * bundled raster styles are told apart by their sources. Read it in `mount`: a basemap
 * switch mounts the view again.
 *
 * @example
 * const faint = onDarkImagery(map) ? 0.36 : 0.16;
 */
export function onDarkImagery(map: MapLibreMap): boolean {
  const sources = map.getStyle()?.sources ?? {};
  return BASEMAP_LIST.some(
    ({ style, theme }) =>
      theme === 'dark' && typeof style !== 'string' && Object.keys(style.sources).every((id) => id in sources)
  );
}

export const TERRAIN_SOURCE_ID = '__terrain-dem';
export const HILLSHADE_LAYER_ID = '__terrain-hillshade';

export const TERRAIN_DEM_SOURCE = {
  type: 'raster-dem' as const,
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  encoding: 'terrarium' as const,
  tileSize: 256,
  maxzoom: 14,
  attribution: 'Elevation © Mapzen / AWS Open Data',
};
