import type { Feature, FeatureCollection, Point } from 'geojson';
import { dataUrl, fetchCachedJson, type ControlValues } from '../../lib/view-types';

export const slug = 'fermentation-atlas';
export const palette = {
  Grain: '#ffc561', Milk: '#99d9ff', Beans: '#ff8d76',
  Plants: '#92e195', Seafood: '#c69dff', Other: '#f6a4ce',
};

export interface Tradition {
  recordId: string;
  foodId: string;
  foodName: string;
  localName: string;
  place: string;
  precision: string;
  process: string;
  substrate: keyof typeof palette;
  ingredients: string;
  timeGroup: string;
  duration?: string;
  context: string;
  producer?: string;
  citation: string;
  verified: string;
  sourceUrl: string;
  coordinateUrl: string;
  extraLabel?: string;
  extraUrl?: string;
}

export type Entry = Feature<Point, Tradition>;
export const load = () => fetchCachedJson<FeatureCollection<Point, Tradition>>(dataUrl(slug + '.geojson'));
export const reset = { query: '', substrate: '', process: '', timeGroup: '', food: '', selection: '' };

export function link(view: string, food: string) {
  const url = new URL(import.meta.env.BASE_URL, location.origin);
  url.search = new URLSearchParams({ view, food }).toString();
  return url.href;
}

export function deepLink(entries: Entry[]) {
  const params = new URLSearchParams(location.search);
  const id = params.get('view') === slug && params.get('food');
  return entries.find(e => e.properties.foodId === id);
}

function fold(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

export function matches(entries: Entry[], controls: ControlValues) {
  const q = fold(String(controls.query).trim());
  return entries.filter(({ properties: p }) =>
    (!controls.food || controls.food === p.foodId) &&
    (!controls.process || controls.process === p.process) &&
    (!controls.substrate || controls.substrate === p.substrate) &&
    (!controls.timeGroup || controls.timeGroup === p.timeGroup) &&
    (!q || fold([p.foodName, p.localName, p.ingredients, p.place, p.context, p.producer].join(' ')).includes(q)));
}

export function camera(entry: Entry) {
  return {
    center: entry.geometry.coordinates as [number, number],
    zoom: { locality: 5.5, region: 4, country: 3 }[entry.properties.precision] ?? 3,
  };
}
