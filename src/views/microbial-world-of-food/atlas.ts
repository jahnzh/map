import type { Feature, Point } from 'geojson';
import { dataUrl, fetchCachedJson, type ControlValues } from '../../lib/view-types.ts';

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

// Views are registered eagerly. Only the page's original URL can request a
// record. Later mounts (style changes and catalog visits) use live controls.
export function entryFood(search: string) {
  const params = new URLSearchParams(search);
  let pending = params.get('view') === slug ? params.get('food') : null;
  return (entries: Entry[], current: string) => {
    const food = pending;
    pending = null;
    if (!food || current !== search) return;
    return entries.find(f => f.properties.foodId === food);
  };
}

// Explicit intersections keep this view independent of sibling downloads.
const breads = ['injera', 'kisra', 'rye-sourdough', 'sourdough'];
const destinations = [
  { view: 'bread-atlas', label: 'Bread atlas', foods: breads },
  { view: 'fermentation-atlas', label: 'Fermentation atlas', foods: [
    ...breads, 'agadagidi', 'bushera', 'champus', 'chicha-de-jora', 'hussuwa', 'kefir', 'kimchi',
    'kinema', 'mahewu', 'miso', 'nunu', 'pozol', 'tempeh', 'yogurt',
  ] },
];

export function related(food: string, base = new URL(import.meta.env.BASE_URL, location.origin)) {
  return destinations.filter(d => d.foods.includes(food)).map(({ view, label }) => {
    const url = new URL(base);
    url.search = new URLSearchParams({ view, food }).toString();
    return { label, url: url.href };
  });
}
