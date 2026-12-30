import { maghrebFoods, reviewedBread, regionalText, type RegionalEvidence } from '../../lib/atlas-evidence.ts';
import type { FeatureCollection, Point } from 'geojson';
import type { ControlValues } from '../../lib/view-types';

interface Registration {
  scheme: string; fileNumber: string; giIdentifier: string; status: string;
  registrationDate: string; verifiedOn: string; notice: string;
}

export function registrationLabel(r: Registration) {
  return [r.scheme, r.fileNumber, r.giIdentifier, r.status, r.registrationDate, 'Checked ' + r.verifiedOn].join(' · ');
}

export interface Bread {
  continent: string; countryName: string; category: string; entry: string; language: string;
  supportTitle?: string; supportUrl?: string; supportLicense?: string; alternateId?: string;
  documentedPlace?: string; flatBreadReference?: string;
  nameSource?: string; sourceTitle?: string; licenseUrl?: string; uncertainty?: string; placeSource?: string;
  id: string; foodName: string; foodId: string; city: string; country: string; note: string;
  localName?: string; bakery?: string; grain?: string; leaven?: string; heat?: string; shape?: string;
  recipe?: string; hydration?: number; flourG?: string; waterG?: string;
  precision: string; sourceUrl: string; citation: string; checked: string;
  nameNote?: Pick<RegionalEvidence, 'name' | 'language' | 'description' | 'scope' | 'citations'>;
  regional?: RegionalEvidence & { registration?: Registration }; italy?: RegionalEvidence; north?: RegionalEvidence; breadWiki?: RegionalEvidence; asia?: RegionalEvidence; west?: RegionalEvidence; displayPrecision?: string; coordinateUrl?: string; recipeUrl?: string; evidenceUrl?: string;
}
export function displayName(row: Bread) {
  return row.regional?.name ?? row.foodName;
}

export type Atlas = FeatureCollection<Point | null, Bread>;

// Keep established landings stable when the same food has several local accounts.
const defaults = new Map([
  ['focaccia', 'focaccia-ita'],
  ['it-cuzzupa-calabria', 'europe-west-bread-it-cuzzupa-calabria-catanzaro'],
  ['it-pitta-calabria', 'europe-west-bread-it-pitta-calabria-catanzaro'],
  ['pane-carasau', 'world-pane-carasau'],
  ['it-puccia', 'west-wiki-bread-it-puccia'],
  ['at-kaisersemmel', 'west-wiki-bread-at-kaisersemmel'],
  ['borlengo', 'world-borlengo'],
  ['it-pagnotta-pasquale', 'europe-west-bread-it-pagnotta-pasquale-cesena-e-valle-del-savio'],
]);

export function foodLanding(features: Atlas['features'], food: string | false | null) {
  if (!food) return;
  const preferred = defaults.get(food);
  if (preferred) return features.find(({ properties: p }) => p.foodId === food && p.id === preferred);
  if (food.startsWith('europe-west-bread-')) {
    return features.find(({ properties: p }) => p.id === food && p.regional?.id === food);
  }
  if (maghrebFoods.includes(food)) {
    return features.find(({ properties: p }) => p.foodId === food && reviewedBread(p));
  }
  return features.find(({ properties: p }) => p.foodId === food || p.alternateId === food || p.asia?.foodId === food);
}

export const facets = {
  continent: 'Region', countryName: 'Country', category: 'Category', entry: 'Record type',
  grain: 'Grain or base', leaven: 'Leavening', heat: 'Heat or oven',
  shape: 'Form or method', hydration: 'Hydration¹', kind: 'Location',
};
type Facet = keyof typeof facets;
export const keys = Object.keys(facets) as Facet[];
export const reset = Object.fromEntries([...keys, 'record', 'food', 'query', 'group'].map(key => [key, '']));
const unknown = 'Unknown';
export function value(row: Bread, key: Facet) {
  if (key === 'kind') return row.bakery ? 'Bakery' : 'Regional';
  if (key === 'hydration') return row.hydration ? row.hydration + '%' : unknown;
  return row[key] ?? unknown;
}
function fold(text: string) {
  // Fold Latin accents but keep vowel signs and voicing marks in other scripts.
  return text.toLowerCase().normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .replaceAll('ø', 'o').replaceAll('ð', 'd').replaceAll('ł', 'l').replaceAll('ß', 'ss')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

const searchText = new WeakMap<Bread, string[]>();

function searchEntries(row: Bread) {
  const cached = searchText.get(row);
  if (cached) return cached;
  const e = row.regional;
  // A name can cover just one town in a multi-town account.
  const narrower = e?.precision === 'region' && e.scopedAliases?.some(a =>
    a.scope !== e.scope && e.scope?.includes(a.scope));
  const local = (narrower || e?.precision === 'country') && e?.scopedAliases?.length ? e.scopedAliases : undefined;
  const common = fold([row.foodName, local ? undefined : row.localName, row.city, row.country,
    row.nameNote?.description, row.nameNote?.scope, row.countryName, row.documentedPlace, row.continent, row.grain, row.bakery, row.category, row.note, row.shape, row.heat,
    regionalText(row.asia), regionalText(row.west), regionalText(row.breadWiki), regionalText(row.north), regionalText(row.italy),
    regionalText(e && local ? { ...e, aliases: [] } : e),
    e?.registration && registrationLabel(e.registration), row.leaven, row.alternateId, row.foodId].join(' '));
  const entries = [common];
  for (const a of local ?? []) {
    // Keep the wider place and description searchable without pairing them with a narrower alias.
    const context = narrower && a.scope !== e?.scope
      ? fold([row.foodName, row.country, row.countryName, row.continent, row.category].join(' '))
      : common;
    entries.push(context + ' ' + fold(a.alias + ' ' + a.scope));
  }
  searchText.set(row, entries);
  return entries;
}

export function predicate(controls: ControlValues, except?: Facet) {
  const query = fold(String(controls.query || '')).split(' ').filter(Boolean);
  const group = controls.group ? new Set(String(controls.group).split(',')) : null;
  return (row: Bread) => {
    if (group && !group.has(row.id)) return false;
    if (controls.food && controls.food !== row.foodId) return false;
    if (!keys.every(k => k === except || !controls[k] || value(row, k) === controls[k])) return false;
    if (!query.length) return true;
    return searchEntries(row).some(text => query.every(term => text.includes(term)));
  };
}

// Bin near neighbours at low zoom. Use a real member as the anchor at every zoom.
// Identical positions share a marker even at maximum zoom.
export function markers(features: Atlas['features'], zoom: number, active?: string) {
  const step = 18 * 360 / (512 * 2 ** Math.floor(zoom));
  const bins = new Map<string, Atlas['features']>();
  for (const f of features) {
    if (!f.geometry) continue;
    const [x, y] = f.geometry.coordinates;
    const key = Math.floor(x / step) + ':' + Math.floor(y / step);
    const bin = bins.get(key);
    if (bin) bin.push(f);
    else bins.set(key, [f]);
  }
  return [...bins.values()].map(bin => {
    const first = bin.find(f => f.properties.id === active) ?? bin.find(f => f.properties.bakery) ?? bin[0];
    const { id, leaven, bakery } = first.properties;
    return { type: 'Feature' as const, geometry: first.geometry!,
      properties: { id, leaven, bakery, size: bin.length, members: bin.map(f => f.properties.id).join(',') } };
  });
}
