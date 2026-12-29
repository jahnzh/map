export interface RegionalEvidence {
  id: string; foodId: string; name: string; aliases: string[]; language: string;
  country: string; region: string; locality: string; precision: string;
  description: string; uncertainty: string; locator: string;
  citations: {
    roles: string[]; credit: string; title: string; articleUrl: string; sourceUrl: string;
    revision: string; revisionUrl: string; license: string; licenseUrl: string;
    changes: string; verifiedOn: string; notice?: string; edition?: string; retrievedOn?: string;
  }[];
  display?: {
    placeId: string; name: string; displayPrecision: string; attribution: string;
    sourceUrl: string; basis: string; retrieved: string; changes: string; licenseUrl: string;
  };
}

export function regionalText(e?: RegionalEvidence) {
  return e ? [e.name, ...e.aliases, e.foodId, e.country, e.region, e.locality, e.description,
    e.display?.name].join(' ') : '';
}

export function scopeLabel(e: RegionalEvidence) {
  return [e.locality, e.region, e.country, e.precision].filter(Boolean).join(' · ');
}

export function regionalLinks(e?: RegionalEvidence) {
  if (!e) return [];
  const links = e.citations.flatMap(c => [
    { label: [c.credit, c.title, c.roles.join(', '), c.edition, c.retrievedOn, c.verifiedOn,
      ...(!c.licenseUrl ? [c.license, c.changes] : [])].filter(Boolean).join(' · '), url: c.articleUrl },
    ...(c.revisionUrl ? [{ label: 'Revision ' + c.revision, url: c.revisionUrl }] : []),
    ...(c.articleUrl !== c.sourceUrl ? [{ label: 'Original reference · ' + c.title, url: c.sourceUrl }] : []),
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
  country?: string; place?: string; asia?: RegionalEvidence; west?: RegionalEvidence;
}

const scopes: Record<string, string[]> = {
  selroti: ['NP', '', '', 'country'],
  amboli: ['IN', 'Maharashtra', '', 'region'],
  baursak: ['KZ', '', '', 'country'],
  'sake-manju': ['JP', '山梨県', '上野原市', 'locality'],
  'chakuli-pitha': ['IN', 'Odisha', '', 'region'],
};

export function sameAssociation(bread: PeerFood, ferment: PeerFood) {
  const id = bread.foodId;
  if (id !== ferment.foodId || id === 'puto' || id === 'palappam') return false;
  if (bread.west || ferment.west) {
    const a = bread.west, b = ferment.west;
    return !!a && !!b && a.foodId === id && b.foodId === id &&
      a.country === b.country && a.region === b.region && a.locality === b.locality && a.precision === b.precision;
  }
  const scope = scopes[id];
  if (!scope) return true;
  function reviewed(e: RegionalEvidence | undefined, key: string) {
    return e?.id === key && e.foodId === (id === 'selroti' ? 'sel-roti' : id) &&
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
