import { expandCredits, type Snapshot } from '../../lib/fermentation-credits.ts';
export { expandCredits };
import { regionalText, sameAssociation, type RegionalEvidence, type PeerFood } from '../../lib/atlas-evidence.ts';
import type { Feature, Point } from 'geojson';
import { dataUrl, fetchCachedJson, type ControlValues } from '../../lib/view-types.ts';

export const slug = 'fermentation-atlas';
export const palette = {
  Grain: '#ffc561', Milk: '#99d9ff', Beans: '#ff8d76',
  Plants: '#92e195', Seafood: '#c69dff', Other: '#f6a4ce',
};

export interface PracticeEvidence extends RegionalEvidence {
  action: 'enrich' | 'new association' | 'new tradition' | 'named form';
  referenceId: string;
  scope: string;
  terms: { term: string; language: string; scope: 'article' | 'evidence' }[];
  settlement?: { corroboration: string; referenceUrl: string };
  unmapped?: string;
  spellingSource?: string;
}

export function practiceLinks(e?: PracticeEvidence) {
  return [
    ...(e?.settlement?.referenceUrl ? [{ label: e.settlement.corroboration, url: e.settlement.referenceUrl }] : []),
    ...(e?.spellingSource ? [{ label: 'Maimará · Jujuy tourism ministry', url: e.spellingSource }] : []),
  ];
}

export interface Tradition {
  recordId: string;
  foodId: string;
  foodName: string;
  localName: string;
  place: string;
  kind: string;
  category: string;
  aliases?: string[];
  language: string;
  continent: string;
  country: string;
  source: string;
  asia?: RegionalEvidence; west?: RegionalEvidence;
  africa?: RegionalEvidence;
  westAfrica?: RegionalEvidence & { referenceId: string };
  westAfricaNotes?: (RegionalEvidence & { referenceId: string; basis: string; action: 'note' | 'alias' })[];
  oceania?: RegionalEvidence;
  latin?: RegionalEvidence & { referenceId?: string };
  maghreb?: RegionalEvidence & { referenceId: string };
  central?: RegionalEvidence & { referenceId: string; parentId?: string };
  sea?: RegionalEvidence;
  maghrebNotes?: (RegionalEvidence & { action: 'note' | 'alias' })[];
  centralNotes?: (RegionalEvidence & { action: 'note' | 'alias' })[];
  seaNotes?: (RegionalEvidence & { action: "note" | "alias" | "native" })[];
  noteOnly?: boolean;
  latinNotes?: RegionalEvidence[];
  africaNotes?: (RegionalEvidence & { basis: string })[];
  nondairy?: PracticeEvidence;
  displayPrecision?: string;
  coordinateCredit?: string;
  legacyUrl?: string;
  legacyPlace?: string;
  licence?: string;
  designation?: boolean;
  evidence?: {label: string; url: string; licence: string; place: string; placeUrl: string; verified: string}[];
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
  coordinateUrl?: string;
  extraLabel?: string;
  extraUrl?: string;
}

export type Entry = Feature<Point | null, Tradition>;
export async function load() {
  const root = await fetchCachedJson<Snapshot>(dataUrl(slug + '.geojson'));
  const others = await Promise.all((root.parts ?? []).map(part => fetchCachedJson<Snapshot>(dataUrl(part))));
  const entries = root.features.concat(...others.map(data => data.features));
  return { ...root, features: expandCredits(root, entries) };
}
export const reset = { scope: '', continent: '', site: '', category: '', kind: '', precision: '', query: '', substrate: '', process: '', timeGroup: '', food: '', selection: '' };

export function link(view: string, food: string) {
  const url = new URL(import.meta.env.BASE_URL, location.origin);
  url.search = new URLSearchParams({ view, food }).toString();
  return url.href;
}

export function requestedFood(params: URLSearchParams) {
  return params.get('view') === slug && params.getAll('food').length === 1 ? params.get('food') : null;
}

// A style reload belongs to the same view. On exit only remove our own
// outstanding filter, as a different view may already have updated the URL.
export function clearFood(outgoing?: string) {
  const url = new URL(location.href);
  const params = url.searchParams;
  const here = params.get('view') === slug;
  if (!params.has('food')) return;
  if (outgoing === undefined && !here) return;
  if (outgoing !== undefined && (here || params.get('food') !== outgoing)) return;
  params.delete('food');
  history.replaceState(history.state, '', url);
}

// A family may span places and local titles. Keep existing family URLs stable
// and let a regional result reopen itself within that family.
const regionalTargets = new Set(['degue-ml', 'leben-ma', 'leben-tn', 'is-do-mabi', 'is-cu-chicha', 'gd20-cacao', 'ht24-cacao']);
const familyTargets = new Map(Object.entries({
  lakh: 'wf-sn-lakh', bilbil: 'wf-td-bilbil', 'palm-wine': 'wf-sl-poyo',
  aklui: 'wf-bj-aklui', dolo: 'wf-bf-dolo', kenkey: 'kenkey-ghana', tchoukoutou: 'tchoukoutou-bj',
  mawe: 'mawe-bj', fura: 'fura-ng', ogi: 'ogi-nigeria', agbelima: 'agbelima-bj',
  attieke: 'attieke-ivory-coast', garri: 'garri-ghana', degue: 'degue-bf', otika: 'otika-ng',
  leben: 'leben-cy', 'laban-rayeb': 'laban-rayeb-eg', 'dz-smen': 'west-cleared-fermentation-dz-smen',
  zebda: 'dz-zebda', jben: 'dz-jben', klila: 'dz-klila', kadid: 'tn-kadid', baghrir: 'dz-baghrir',
  sfenj: 'dz-lesfeng', baursak: 'asia-east-fermentation-baursak',
  suzma: 'uz-suzma', chalap: 'kg-chalap', katyk: 'kz-katyk',
  kumis: 'kumis-mongolia', boza: 'boza-istanbul', ayran: 'asia-east-fermentation-ayran',
  kefir: 'kefir-north-caucasus', maksym: 'asia-east-fermentation-maksym',
  kurut: 'asia-east-fermentation-kurut', yogurt: 'yogurt-istanbul',
}));

export function familyName(entries: Entry[], food: string) {
  const anchor = familyTargets.get(food);
  return entries.find(e => e.properties.foodId === food && (!anchor || e.id === anchor))?.properties.foodName;
}

export function focusId(p: Tradition) {
  return p.recordId.startsWith('wf-') || p.maghreb || p.central || p.sea || regionalTargets.has(p.recordId) ? p.recordId : p.foodId;
}

export function deepLink(entries: Entry[], initialFood: string | null) {
  const id = requestedFood(new URLSearchParams(location.search));
  const family = id && familyTargets.get(id);
  const focus = id && id === initialFood ? entries.find(e =>
    family ? e.properties.foodId === id && e.properties.recordId === family :
    id.startsWith('wf-') || regionalTargets.has(id) || e.properties.maghreb?.id === id || e.properties.central?.id === id || e.properties.sea?.id === id ? e.properties.recordId === id :
    id === 'appam' ? e.properties.recordId === 'appam-kerala' && e.properties.foodId === id
      : id === 'selroti' ? e.properties.recordId === 'selroti-np'
      : e.properties.foodId === id || e.properties.asia?.foodId === id) : undefined;
  if (!focus) clearFood();
  return focus;
}

export function relatedFoods(view: string, entry: Tradition, records: { properties: PeerFood }[]) {
  // These regional accounts do not identify the Nigerian palm wine samples.
  if (view === 'microbial-world-of-food' && entry.foodId === 'palm-wine' && entry.westAfrica) return [];
  // Kyrgyz use and the Yaghnob staple have no corresponding sampling sites.
  if (view === 'microbial-world-of-food' && entry.central) return [];
  // Microbial's cacao record describes Colombian samples only.
  if (view === 'microbial-world-of-food' && entry.foodId === 'cacao' && entry.country !== 'CO') return [];
  // Bread catalogues these two variants individually as well as the wider family.
  const variants: Record<string, string> = {
    'rye-sourdough-westphalia': 'pumpernickel',
    'rye-sourdough-moscow': 'borodinsky',
  };
  const ids = [entry.foodId];
  if (view === 'bread-atlas' && variants[entry.recordId]) ids.push(variants[entry.recordId]);
  return ids.flatMap(id => {
    const target = records.find(r => r.properties.foodId === id &&
      (view !== 'bread-atlas' || id !== entry.foodId || sameAssociation(r.properties, entry)));
    return target ? [{ view, foodId: id, foodName: target.properties.foodName }] : [];
  });
}

function fold(text: string) {
  // Ignore Latin accents and optional Arabic vowel marks for search only. Vowel signs in Indic and Thai names
  // and voicing marks in Japanese carry meaning.
  return text.toLowerCase().normalize('NFKD').replace(/[\u064B-\u0652]/gu, '').replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC').replaceAll('ß', 'ss').replaceAll('ł', 'l').replace(/[’'‐–-]/g, ' ').trim();
}

// Put exact regional names before incidental matches inside longer words.
export function orderedResults(results: Entry[], query: string) {
  const term = fold(query);
  const exact = new Set(term ? results.filter(({ properties: p }) =>
    [p.foodName, p.localName, ...(p.aliases ?? []),
      ...[...(p.westAfricaNotes ?? []), ...(p.seaNotes ?? []), ...(p.centralNotes ?? []), ...(p.maghrebNotes ?? [])].filter(n => n.action === 'alias' || n.action === 'native').map(n => n.name)]
      .some(name => name && fold(name) === term)) : []);
  return [...results].sort((a, b) => Number(exact.has(b)) - Number(exact.has(a)) ||
    a.properties.foodName.localeCompare(b.properties.foodName));
}

// A comparison is visible in its record but does not attest a food or place.
export function isComparison(note: RegionalEvidence) {
  return ['language contrast', 'terminology contrast', 'historical comparison'].includes(note.placeRole ?? '');
}

const index = new WeakMap<Tradition, string>();
function searchable(p: Tradition) {
  let value = index.get(p);
  if (value === undefined) {
    value = fold([p.foodName, p.localName, ...(p.aliases ?? []), ...(p.evidence ?? []).map(e => e.place), regionalText(p.asia), regionalText(p.west),
      regionalText(p.nondairy), regionalText(p.africa), p.westAfrica?.placeRole, p.westAfrica?.region, regionalText(p.latin), regionalText(p.oceania), regionalText(p.sea), regionalText(p.central), regionalText(p.maghreb),
      ...(p.nondairy?.terms.filter(t => t.scope === 'evidence').map(t => t.term) ?? []),
      p.ingredients, p.place, p.legacyPlace, p.country,
      p.continent, p.context, p.producer, p.category, p.process, p.foodId, p.source].join(' '));
    index.set(p, value);
  }
  return value;
}

export const site = (entry: Entry) => entry.geometry?.coordinates.join(',') ?? '';
export function matches(entries: Entry[], controls: ControlValues) {
  const query = String(controls.query ?? '').trim();
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  // Repeated words in names like Kai-Kai must match twice.
  const terms = tokens.length === 2 && tokens[0] === tokens[1] ? [tokens.join(" ")] : tokens;
  const noteHits = new Set<Entry>();
  const results = entries.filter(e => {
    const p = e.properties;
    const scope = controls.scope;
    if (scope === 'enrichments' && p.nondairy?.action !== 'enrich') return false;
    if (scope === 'associations' && (p.designation || p.nondairy?.action === 'enrich')) return false;
    if (scope === 'designations' && !p.designation) return false;
    if (scope === 'foods' && p.designation) return false;
    if (!(
      (!controls.food || controls.food === p.foodId) &&
      (!controls.site || controls.site === site(e)) &&
      (!controls.continent || controls.continent === p.continent) &&
      (!controls.precision || controls.precision === p.precision) &&
      (!controls.kind || controls.kind === p.kind) &&
      (!controls.category || controls.category === p.category) &&
      (!controls.process || controls.process === p.process) &&
      (!controls.substrate || controls.substrate === p.substrate) &&
      (!controls.timeGroup || controls.timeGroup === p.timeGroup))) return false;
    // The lowercase spelling is also a common substring in unrelated descriptions.
    if (query === 'come') {
      if (controls.site || p.recordId !== 'wf-tg-kom' ||
          !p.westAfricaNotes?.some(n => n.id === 'wf-tg-come' && n.action === 'alias' && n.name === query)) return false;
      noteHits.add(e);
      return true;
    }
    if (terms.every(term => searchable(p).includes(term))) return true;
    // A market or study mentioned in one note cannot inherit the parent point.
    if (controls.site || ![...(p.westAfricaNotes ?? []), ...(p.africaNotes ?? []), ...(p.latinNotes ?? []), ...(p.seaNotes ?? []), ...(p.centralNotes ?? []), ...(p.maghrebNotes ?? [])].some(note => {
      if (note.id === 'wf-tg-come' || isComparison(note)) return false;
      const evidence = p.westAfricaNotes?.some(n => n === note) ? { ...note, uncertainty: "" } : note;
      const text = fold(regionalText(evidence) + (note.precision === 'country' && p.precision === 'country'
        ? ' ' + p.place : ''));
      return terms.every(term => text.includes(term));
    })) return false;
    noteHits.add(e);
    return true;
  });
  return noteHits.size ? results.map(e => noteHits.has(e) ? { ...e, properties: { ...e.properties, noteOnly: true }, geometry: null } : e) : results;
}

export function groupSites(entries: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const e of entries) {
    if (!e.geometry) continue;
    const id = site(e);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(e);
  }
  return groups;
}

// Stable Mercator cells at integer zooms. Keep the selected site independent.
// A cluster sits on a real member and opens at the first zoom that splits it.
function cell(entry: Entry, zoom: number) {
  const [lon, lat] = entry.geometry!.coordinates;
  const scale = 2 ** zoom * 8;
  const x = Math.floor((lon + 180) / 360 * scale);
  const y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * scale);
  return x + '/' + y;
}

export function clusters(sites: Map<string, Entry[]>, zoom: number, selected?: Entry) {
  const level = Math.floor(zoom);
  const groups = new Map<string, Entry[]>();
  for (const [id, entries] of sites) {
    const key = level >= 12 || (selected && site(selected) === id) ? id : cell(entries[0], level);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(...entries);
  }
  return [...groups.values()].map(entries => {
    let expand = level;
    if (entries.some(e => site(e) !== site(entries[0]))) {
      do { expand++; } while (expand < 12 && entries.every(e => cell(e, expand) === cell(entries[0], expand)));
    }
    return { entries, expand: expand > level ? expand : 0 };
  });
}

export function camera(entry: Entry) {
  if (!entry.geometry) return undefined;
  return {
    center: entry.geometry.coordinates as [number, number],
    zoom: { locality: 5.5, region: 4, country: 3 }[entry.properties.precision] ?? 3,
  };
}
