export interface RegionalEvidence {
  id: string; foodId: string; name: string; aliases: string[]; language: string;
  country: string; region: string; locality: string; precision: string;
  description: string; uncertainty: string; locator: string;
  parentId?: string; historical?: boolean; currentMakerEligible?: boolean; associationOnly?: boolean; sense?: string;
  scopedAliases?: { alias: string; scope: string }[];
  scope?: string; placeRole?: string; relatedName?: string; relatedScope?: string;
  citations: {
    earlierHistory?: string; legacyNotice?: string; legacyLicenseUrl?: string;
    roles: string[]; locator?: string; credit: string; title: string; articleUrl: string; sourceUrl: string;
    accessUrl?: string; updated?: string; revision?: string; revisionUrl?: string; license: string; licenseUrl: string;
    changes: string; verifiedOn: string; history?: string; termsUrl?: string; notice?: string; edition?: string; retrievedOn?: string;
  }[];
  display?: {
    placeId: string; name: string; displayPrecision: string; attribution: string;
    sourceUrl: string; basis: string; retrieved: string; changes: string; licenseUrl: string;
  };
}

function roleLabel(e: RegionalEvidence) {
  return e.placeRole?.replaceAll('_', ' ');
}

export function regionalText(e?: RegionalEvidence) {
  return e ? [e.name, ...e.aliases, e.foodId, e.country, e.region, e.locality, e.description,
    e.display?.name, roleLabel(e), e.scope, e.relatedName, e.relatedScope, e.uncertainty].join(' ') : '';
}

export function scopeLabel(e: RegionalEvidence) {
  return [e.locality, e.region, e.country, e.precision, roleLabel(e), e.scope].filter(Boolean).join(' · ');
}

export function regionalLinks(e?: Pick<RegionalEvidence, 'citations' | 'display'>) {
  if (!e) return [];
  const links = e.citations.flatMap(c => [
    { label: [c.credit, c.title, c.locator, c.roles.join(', '), c.edition,
      c.updated && 'Updated ' + c.updated, c.retrievedOn, c.verifiedOn,
      ...(!c.licenseUrl ? [c.license, c.changes] : [])].filter(Boolean).join(' · '), url: c.articleUrl },
    ...(c.accessUrl && c.accessUrl !== c.articleUrl ? [{ label: 'Accessed article · ' + c.title, url: c.accessUrl }] : []),
    ...(c.history ? [{ label: 'Contributor history · ' + c.title, url: c.history }] : []),
    ...(c.earlierHistory ? [{ label: 'Earlier contributor history · ' + c.title, url: c.earlierHistory }] : []),
    ...(c.termsUrl ? [{ label: 'Reference terms', url: c.termsUrl }] : []),
    ...(c.revisionUrl ? [{ label: 'Revision ' + c.revision, url: c.revisionUrl }] : []),
    ...(c.articleUrl !== c.sourceUrl ? [{ label: 'Original reference · ' + c.title, url: c.sourceUrl }] : []),
    ...(c.legacyNotice && c.legacyLicenseUrl ? [{ label: c.legacyNotice, url: c.legacyLicenseUrl }] : []),
    ...(c.licenseUrl ? [{ label: c.license + ' · ' + c.changes, url: c.licenseUrl }] : []),
  ]);
  if (e.display) {
    const d = e.display;
    links.push({ label: ['Regional reference', d.name, d.displayPrecision, d.attribution, d.retrieved].join(' · '), url: d.sourceUrl });
    links.push({ label: d.changes, url: d.licenseUrl });
  }
  return links;
}

// The inspector keys each link by URL. Several citations can share a licence.
export function uniqueLinks(links: { label: string; url: string }[]) {
  const byUrl = new Map<string, Set<string>>();
  for (const { label, url } of links) {
    if (!byUrl.has(url)) byUrl.set(url, new Set());
    byUrl.get(url)!.add(label);
  }
  return Array.from(byUrl, ([url, labels]) => ({ url, label: [...labels].join(' · ') }));
}

export interface PeerFood {
  foodId: string; foodName: string; id?: string; recordId?: string;
  breadWiki?: RegionalEvidence; maghreb?: RegionalEvidence; precision?: string; city?: string;
  country?: string; place?: string; asia?: RegionalEvidence; west?: RegionalEvidence;
}

const scopes: Record<string, string[]> = {
  khambir: ['IN', 'Leh district', 'Sabu', 'locality'],
  bhatooru: ['IN', 'Chamba', 'Dalhousie', 'locality'],
  siddu: ['IN', 'Chamba', 'Khajjiar', 'locality'],
  selroti: ['NP', '', '', 'country'],
  amboli: ['IN', 'Maharashtra', '', 'region'],
  baursak: ['KZ', '', '', 'country'],
  'sake-manju': ['JP', '山梨県', '上野原市', 'locality'],
  'chakuli-pitha': ['IN', 'Odisha', '', 'region'],
};

// These four country-level pairs have bilingual titles. No inferred links for
// Moroccan Baghrir or for the narrower leavened version of Kesra.
const maghrebPairs = new Map([
  ['baghrir', ['world-baghrir', 'dz-baghrir', 'DZA', 'Algeria', 'country · label point']],
  ['matloue', ['south-dz-matloue', 'dz-matloue', 'DZA', 'Algeria', 'country']],
  ['khobz-eddar', ['south-dz-khobz-eddar', 'dz-eddar', 'DZA', 'Algeria', 'country']],
  ['batbout', ['south-ma-batbout', 'ma-batbout', 'MAR', 'Morocco', 'country']],
]);

export const maghrebFoods = [...maghrebPairs.keys()];

export function reviewedBread(row: PeerFood) {
  const pair = maghrebPairs.get(row.foodId);
  if (!pair) return undefined;
  const [breadId, , iso, place, precision] = pair;
  const e = row.breadWiki;
  return row.id === breadId && row.country === iso && row.city === place && row.precision === precision &&
    (breadId === 'world-baghrir' ? !e : e?.id === breadId && e.foodId === row.foodId &&
      e.country === iso.slice(0, 2) && e.precision === 'country' && !e.region && !e.locality);
}

export function breadPeer(bread: PeerFood, target: PeerFood) {
  return (bread.foodName === target.foodName || maghrebPairs.has(bread.foodId)) && sameAssociation(bread, target);
}

export function sameAssociation(bread: PeerFood, ferment: PeerFood) {
  const id = bread.foodId;
  if (id !== ferment.foodId || id === 'puto' || id === 'palappam' || id === 'pane-di-laterza') return false;
  // Bread documents Tashkent specifically, Fermentation only a national listing.
  if (id === 'obi-non' || id === 'kesra') return false;
  const pair = maghrebPairs.get(id);
  if (pair || ferment.maghreb) {
    const e = ferment.maghreb;
    if (!pair || !e) return false;
    const [, recordId, iso, place] = pair;
    return reviewedBread(bread) === true && e.placeRole === 'culinary listing' &&
      ferment.recordId === recordId && e.id === recordId && e.foodId === id &&
      e.country === iso.slice(0, 2) && ferment.country === e.country && ferment.place === place &&
      e.precision === 'country' && ferment.precision === e.precision && !e.region && !e.locality;
  }
  // The reviewed Appam family link covers these two records only. A new
  // regional use of the same name needs its own peer review.
  if (id === 'appam') return bread.id === 'world-appam' && bread.country === 'LKA' &&
    ((ferment.recordId === 'appam-kerala' && ferment.country === 'IN') ||
     (ferment.recordId === 'appam-sri-lanka' && ferment.country === 'LK'));
  if (id === 'lahoh') return bread.id === 'lahoh-som' && bread.country === 'SOM' &&
    ferment.recordId === 'lahoh-somalia' && ferment.country === 'SO';
  if (bread.west || ferment.west) {
    const a = bread.west, b = ferment.west;
    return !!a && !!b && a.foodId === id && b.foodId === id &&
      a.country === b.country && a.region === b.region && a.locality === b.locality && a.precision === b.precision;
  }
  const scope = scopes[id];
  if (!scope) return true;
  function reviewed(e: RegionalEvidence | undefined, key: string) {
    const role = id === 'khambir' ? 'household_presence'
      : id === 'bhatooru' || id === 'siddu' ? 'survey_observation' : undefined;
    return (!role || e?.placeRole === role) && e?.id === key && e.foodId === (id === 'selroti' ? 'sel-roti' : id) &&
      [e.country, e.region, e.locality, e.precision].every((v, i) => v === scope[i]);
  }
  const inputId = id === 'selroti' ? 'sel-roti' : id;
  if (bread.id !== 'asia-east-bread-' + inputId || !reviewed(bread.asia, bread.id)) return false;
  if (id === 'selroti') return ferment.recordId === 'selroti-np' && ferment.country === 'NP';
  if (id === 'chakuli-pitha') {
    return ferment.recordId === 'chakuli-pitha-in-odisha-india' &&
      ferment.country === 'IN' && ferment.place === 'Odisha, India';
  }
  return ferment.recordId === 'asia-east-fermentation-' + id && reviewed(ferment.asia, ferment.recordId);
}
