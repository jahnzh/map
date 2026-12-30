import { useEffect, useState } from 'react';
import { dataUrl, fetchCachedJson } from './view-types';
import { regionalLinks, scopeLabel, uniqueLinks, type RegionalEvidence } from './atlas-evidence';

export function RegionalNotes({ evidence, id }: { evidence?: RegionalEvidence; id: string }) {
  if (!evidence) return null;
  const e = evidence;
  return <>
    <small>Documented · <span dir="auto" lang={e.language}>{e.name}</span> · {scopeLabel(e)}</small>
    {e.scopedAliases?.map(a => <div key={a.alias}>{a.alias} · {a.scope}</div>)}
    {!e.scopedAliases && !!e.aliases.length && <div>Local names · {e.aliases.join(' · ')}</div>}
    {e.relatedName && <div>Related name · {e.relatedName} · {e.relatedScope}</div>}
    {e.id !== id && <p>{e.description} {e.uncertainty}</p>}
    <details>
      <summary>Regional evidence and credits</summary>
      <p>{e.locator}</p>
      {e.display && <p>{e.display.name} · {e.display.displayPrecision} · {e.display.basis}</p>}
      {uniqueLinks(regionalLinks(e)).map(link => <p key={link.url}>
        <a href={link.url} target="_blank" rel="noreferrer">{link.label} ↗</a>
      </p>)}
      {e.citations.map(c => c.notice && <p key={c.revisionUrl || c.sourceUrl}>{c.notice}</p>)}
    </details>
  </>;
}

export function Glossary({ query }: { query: string }) {
  const [terms, setTerms] = useState<RegionalEvidence[]>([]);
  useEffect(() => {
    void fetchCachedJson<RegionalEvidence[]>(dataUrl('bread-atlas-glossary.json')).then(setTerms).catch(() => {});
  }, []);
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return terms.filter(term => term.name.toLowerCase().includes(q)).map(term =>
    <article key={term.id}><strong>Glossary · {term.name}</strong>
      <RegionalNotes evidence={term} id="" />
    </article>);
}

export function AtlasDownloads({ atlas }: { atlas: 'bread' | 'fermentation' }) {
  const files = {
    'asia-cc-by': 'Asian studies · CC BY 4.0',
    'asia-cn-notice': 'China · official annex facts',
    'asia-mixed': 'Asian Wikimedia adaptations · CC BY-SA 4.0 with separately credited sources',
    'asia-wiki': 'Asia · CC BY-SA 4.0',
    'asia-maff': 'Japan · MAFF · PDL 1.0',
    'west-wiki': 'Western regions · CC BY-SA 4.0',
    'west-core': 'Western regions · CC BY 4.0',
    ...(atlas === 'bread' ? {
      'next-wiki': 'World breads · CC BY-SA 4.0',
      'south-wiki': 'Africa and the Americas · CC BY-SA 4.0',
      'north-heritage': 'Finnish heritage · CC BY 4.0',
      'north-wiki': 'Northern regional accounts · CC BY-SA 4.0',
      'north-facts': 'Swedish facts · individual source notices',
      'regional-wiki': 'Regional bread traditions · CC BY-SA 4.0',
      'eu-gi-facts': 'EU protected bread · registration facts and source notices',
      'emilia-by': 'Emilia-Romagna · regional accounts · CC BY 4.0',
      'campania-by': 'Campania · public authorities · CC BY 4.0',
      sicilia: 'Sicilia · CC BY-SA 4.0, municipal CC BY 4.0 and Buccheri source notices',
      western: 'European regional breads · CC BY-SA 4.0 with a CC BY 4.0 municipal source',
      practices: 'Local breads and practices · CC BY-SA 4.0',
      'tiger-name': 'Dutch Crunch usage · CC BY-SA 4.0 with a CC BY-SA 3.0 notice',
      'swazi-name': 'Swazi meal naming note · EU reuse with acknowledgement',
      'basotho-by': 'Basotho cereal breads · CC BY 4.0',
      'italy-by-sa': 'Italy · Wikipedia · CC BY-SA 4.0',
      'italy-by': 'Troina · municipal account · CC BY 4.0',
      glossary: 'Glossary · CC BY-SA 4.0',
    } :
      { sudan: 'Maloha · Creative Commons Attribution (version unspecified)',
        mangareva: 'Mangareva Islands · Historical popoe · CC BY 4.0',
        'africa-central': 'Chad and Cameroon · Central African culinary inventories · CC BY-SA 4.0',
        'africa-west-sahel': 'West Africa · Wikipedia, Wiktionary and Wikivoyage · CC BY-SA 4.0 with earlier CC BY-SA 3.0 notices',
        'africa-west-liberia': 'Liberia · Awoyale et al. · CC BY 4.0',
        'africa-west-regional': 'West African regional accounts · CC BY-SA 4.0 with earlier CC BY-SA 3.0 notices',
        'africa-west-dolo': 'Ouagadougou Dolo survey · CC BY 3.0',
        'africa-west-by-sa': 'West African inventories and names · CC BY-SA 4.0',
        'africa-west': 'West African studies · CC BY 4.0',
        'maghreb-by': 'Maghreb · Regional studies · CC BY 4.0',
        'maghreb-by-sa': 'Maghreb · Local names and foods · CC BY-SA 4.0',
        'central-by': 'Central Asia · Historical and field studies · CC BY 4.0',
        'central-by-sa': 'Central Asia · Regional names and uses · CC BY-SA 4.0',
        'sea-local-by': 'Timor-Leste · Lautem field account · CC BY 4.0',
        'sea-local-by-sa': 'Cambodia, Laos and Singapore · Regional foods and names · CC BY-SA 4.0',
        'sea-by': 'Southeast Asian food names and places · CC BY 4.0',
        'sea-by-sa': 'Indonesian studies and market observations · CC BY-SA 4.0',
        haiti: 'Haiti · Project cacao · Factual summary with ILO credits',
        grenada: 'Grenada · Estate cacao · US public domain source',
        'cuba-history': 'Cuba · Historical accounts · Source terms by edition',
        'island-accounts': 'Eastern Cuba and El Seibo · CC BY-SA 4.0',
        barbados: 'Barbados · Historical accounts · Public domain sources',
        'puerto-rico': 'Puerto Rico · Maví · CC BY-SA 4.0',
        'latin-america': 'Latin America and the Caribbean · CC BY 4.0',
        shuar: 'Shuar account · Ecuador · CC BY 3.0',
        africa: 'African culinary evidence · CC BY 4.0', nondairy: 'Africa and Latin America · CC BY 4.0', 'west-cider': 'Cider designations · Licence Ouverte 2.0', areas: 'Cider areas · Licence Ouverte' }),
  };
  return <details>
    <summary>Download regional evidence</summary>
    <p>JSON files include sources and changes. Keep contributor credits and licence links with reused records. Supplementary sources retain their own terms.</p>
    {Object.entries(files).map(([key, title]) => <p key={key}>
      <a download href={dataUrl(atlas + '-atlas-' + key + '.json')}>{title} ↓</a>
    </p>)}
  </details>;
}
