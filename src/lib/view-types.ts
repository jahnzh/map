import type { Map as MapLibreMap } from 'maplibre-gl';
import type { BasemapId } from './basemaps';

export type ProjectionMode = 'globe' | 'mercator';

export type ViewCategory =
  | 'coffee'
  | 'space'
  | 'infrastructure'
  | 'earth'
  | 'society'
  | 'nature'
  | 'outdoors'
  | 'agent';

export const VIEW_CATEGORIES: Record<ViewCategory, { label: string; order: number }> = {
  coffee: { label: 'Coffee & Culture', order: 1 },
  space: { label: 'Space & Sky', order: 2 },
  infrastructure: { label: 'Infrastructure', order: 3 },
  earth: { label: 'Earth & Live', order: 4 },
  society: { label: 'Society & History', order: 5 },
  nature: { label: 'Nature & Bio', order: 6 },
  outdoors: { label: 'Outdoors & Terrain', order: 7 },
  agent: { label: 'Agent Built', order: 8 },
};

export interface CameraPreset {
  center: [number, number]; // [lng, lat]
  zoom: number;
  pitch?: number;
  bearing?: number;
}

export interface RangeControl {
  id: string;
  type: 'range';
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  format?: (val: number) => string;
}

export interface ToggleControl {
  id: string;
  type: 'toggle';
  label: string;
  defaultValue: boolean;
}

export interface SelectControl {
  id: string;
  type: 'select';
  label: string;
  options: { value: string; label: string }[];
  defaultValue: string;
}

export type ViewControl = RangeControl | ToggleControl | SelectControl;
export type ControlValues = Record<string, number | boolean | string>;

export interface SelectedFeature {
  title: string;
  subtitle?: string;
  properties: Record<string, string | number>;
  citation?: string;
  /** The primary source's page, shown as "Open primary source". */
  url?: string;
  /**
   * Further links, shown under "Open primary source", each under a label that says
   * what the page is. For a page about the feature that is not the primary source,
   * such as a record page hosted by someone else.
   *
   * @example
   * links: [{ label: 'This storm in the IBTrACS Browser (hosted by NCICS)', url: 'https://ncics.org/ibtracs/index.php?name=v04r01-2005236N23285' }]
   */
  links?: { label: string; url: string }[];
}

export interface ViewBookmark {
  label: string;
  description: string;
  camera: CameraPreset;
  /**
   * Control values to set when the bookmark is picked, keyed by control id,
   * applied as if the visitor had changed each control. Use it when the
   * bookmark's subject is only on the map at one value of a control.
   * Ids that name no control of the view are ignored.
   *
   * @example
   * { label: 'Great Lakes, 1994', description: '…', camera: { center: [29.5, -2], zoom: 5 }, controls: { year: 1994 } }
   */
  controls?: ControlValues;
}

export interface LegendStop {
  color: string;
  label: string;
}

export interface ViewHandle {
  update?: (controls: ControlValues) => void;
  cleanup: () => void;
}

/**
 * Sets control values of the mounted view, keyed by control id, as if the visitor
 * had changed each control: the panel shows the new values and `update` runs with
 * them. It is the fifth argument of `mount`, for a view that moves its own controls
 * (auto-play moving a slider); a view that never does leaves the argument out. Ids
 * that name no control of the view are ignored, and so is a call from a view that is
 * no longer mounted.
 *
 * Loop guard: values equal to the current ones change nothing, so `update` does not
 * run for them. In `update`, compare an incoming value with what the view shows and
 * take it as the visitor's only when it differs. A view that answers every `update`
 * with a new value would still loop.
 *
 * @example
 * async mount(map, controls, onSelect, onStatus, setControls) {
 *   let year = Number(controls.year);
 *   const timer = window.setInterval(() => {
 *     year += 1;
 *     setControls({ year }); // the slider follows; update() sees the same year and does nothing
 *   }, 900);
 *   return {
 *     update(next) {
 *       if (Number(next.year) !== year) year = Number(next.year); // the visitor moved the slider
 *     },
 *     cleanup: () => window.clearInterval(timer),
 *   };
 * }
 */
export type SetViewControls = (values: ControlValues) => void;

export interface ControlPanelProps {
  values: ControlValues;
  setControls: SetViewControls;
  flyTo: (camera: CameraPreset) => void;
}

export interface MapViewDefinition {
  id: string;
  category: ViewCategory;
  order?: number;
  title: string;
  shortTitle: string;
  badge: string;
  subtitle: string;
  tags: string[];
  source: {
    label: string;
    url?: string;
  };
  stage: {
    basemap: BasemapId;
    projection: ProjectionMode;
    terrain?: boolean;
    /** Set false to let MapLibre skip camera animations under reduced motion. */
    essentialFlights?: boolean;
    camera: CameraPreset;
  };
  controls: ViewControl[];
  /** Custom presentation for views with linked charts and controls. */
  ControlPanel?: import('react').ComponentType<ControlPanelProps>;
  legend: {
    title: string;
    gradient?: string;
    stops: LegendStop[];
  };
  bookmarks: ViewBookmark[];
  mount: (
    map: MapLibreMap,
    controls: ControlValues,
    onSelect: (feature: SelectedFeature | null) => void,
    onStatus: (status: string) => void,
    setControls: SetViewControls
  ) => ViewHandle | Promise<ViewHandle>;
}

export function defineView(view: MapViewDefinition): MapViewDefinition {
  return view;
}

export function getDefaultControlValues(view: MapViewDefinition): ControlValues {
  const values: ControlValues = {};
  for (const ctrl of view.controls) {
    values[ctrl.id] = ctrl.defaultValue;
  }
  return values;
}

/**
 * Resolves a path under public/data/ relative to Vite's configured BASE_URL,
 * so views work identically on localhost, jahnzh.github.io/map/, and map.pecori.no.
 */
export function dataUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = relativePath.replace(/^\/+/, '');
  const ver = typeof __BUILD_ID__ !== 'undefined' ? `?v=${__BUILD_ID__}` : '';
  return `${cleanBase}data/${cleanPath}${ver}`;
}

/**
 * Shared in-memory JSON cache so switching views back & forth is instantaneous.
 */
const jsonCache = new Map<string, Promise<unknown>>();
export function fetchCachedJson<T>(url: string): Promise<T> {
  const existing = jsonCache.get(url);
  if (existing) return existing as Promise<T>;
  const req = fetch(url).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status} loading ${url}`);
    return r.json();
  });
  jsonCache.set(url, req);
  req.catch(() => jsonCache.delete(url));
  return req as Promise<T>;
}

/**
 * Computes antimeridian-safe great-circle arc segments between two [lng, lat]
 * coordinates so trans-Pacific routes curve cleanly around the 3D globe.
 */
export function greatCircleArcSegments(
  from: [number, number],
  to: [number, number],
  steps = 64
): [number, number][][] {
  const DEG = Math.PI / 180;
  const toVec = ([lon, lat]: [number, number]): [number, number, number] => [
    Math.cos(lat * DEG) * Math.cos(lon * DEG),
    Math.cos(lat * DEG) * Math.sin(lon * DEG),
    Math.sin(lat * DEG),
  ];
  const p1 = toVec(from);
  const p2 = toVec(to);
  const dot = Math.max(-1, Math.min(1, p1[0] * p2[0] + p1[1] * p2[1] + p1[2] * p2[2]));
  const omega = Math.acos(dot);
  const sinO = Math.sin(omega);

  const segments: [number, number][][] = [[]];
  let prevLon: number | null = null;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let x: number, y: number, z: number;
    if (sinO < 1e-5) {
      [x, y, z] = p1;
    } else {
      const a = Math.sin((1 - t) * omega) / sinO;
      const b = Math.sin(t * omega) / sinO;
      x = a * p1[0] + b * p2[0];
      y = a * p1[1] + b * p2[1];
      z = a * p1[2] + b * p2[2];
    }
    const lat = Math.asin(Math.max(-1, Math.min(1, z))) / DEG;
    const lon = Math.atan2(y, x) / DEG;

    if (prevLon !== null && Math.abs(lon - prevLon) > 180) {
      segments.push([]);
    }
    segments[segments.length - 1].push([lon, lat]);
    prevLon = lon;
  }
  return segments.filter((s) => s.length >= 2);
}
