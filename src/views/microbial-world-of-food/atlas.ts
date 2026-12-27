import type { Feature, Point } from 'geojson';
import { dataUrl, fetchCachedJson, type ControlValues } from '../../lib/view-types';

export const slug = 'microbial-world-of-food';
export const colors = {
  Sample: '#56e1bd', Archive: '#c6a1ff', Review: '#ffbf65', Starter: '#ff7898', Mixed: '#83c7ff',
};
export const roles = {
  Sample: 'Detected in study material',
  Archive: 'Reidentified collection specimen',
  Starter: 'Deliberate starter use',
  Review: 'Reported food association',
};

interface Taxon {
  name: string;
  group: string;
  alias?: string;
  aliasUrl?: string;
  aliasAuthor?: string;
}
interface Evidence {
  id: string;
  country: string;
  precision: string;
  foodId: string;
  foodName: string;
  kind: keyof typeof roles;
  geography: string;
  finding: string;
  organisms: Taxon[];
  citation: string;
  sourceUrl: string;
  locator: string;
  verified: string;
}
export type Entry = Feature<Point, Evidence>;
export const load = () => fetchCachedJson<{features: Entry[]}>(dataUrl(slug + '.geojson'));
export const center = (entry: Entry) => entry.geometry.coordinates as [number, number];
export const overview = { center: [27, 24] as [number, number], zoom: 1.92 };
export const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's');
export const defaults = { food: '', organism: '', record: '' };

export function matches(entries: Entry[], values: ControlValues) {
  return entries.filter(({properties: p}) =>
    (!values.food || p.foodId === values.food) &&
    (!values.organism || p.organisms.some(t => t.name === values.organism)));
}

export function related(food: string) {
  const links = [];
  const url = new URL(import.meta.env.BASE_URL, location.origin);
  if (['injera', 'rye-sourdough', 'sourdough'].includes(food)) {
    links.push({ label: 'Bread atlas', url: url + '?view=bread-atlas&food=' + food });
  }
  if (['injera', 'sourdough', 'rye-sourdough', 'kimchi', 'tempeh', 'kefir', 'yogurt', 'miso'].includes(food)) {
    links.push({ label: 'Fermentation atlas', url: url + '?view=fermentation-atlas&food=' + food });
  }
  return links;
}
