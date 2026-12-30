import type { Entry, Tradition } from '../views/fermentation-atlas/atlas.ts';
import type { RegionalEvidence } from './atlas-evidence.ts';

type Citation = RegionalEvidence['citations'][number];
export type Snapshot = GeoJSON.FeatureCollection<GeoJSON.Point | null, Tradition> & {
  parts?: string[];
  maghrebCredits?: Record<string, Omit<Citation, 'locator' | 'roles'>>;
};

// For Maghreb citations the snapshot stores one copy per work. Keep each use's own role and locator.
// Clone the affected records so repeated loads never modify the fetch cache.
export function expandCredits(root: Snapshot, entries: Entry[]) {
  const credits = root.maghrebCredits;
  function expand<T extends RegionalEvidence>(e: T): T {
    return { ...e, citations: e.citations.map((c: Citation & {key?: string}) => {
      const source = c.key && credits?.[c.key];
      if (!source) throw new Error('Missing citation for ' + e.id);
      return { ...source, ...c };
    }) };
  }
  return entries.map(f => {
    const p = f.properties;
    // Older snapshots repeat the inventory URL in the display string.
    // Preserve that exact display and exported attribute for either format.
    const inventory = p.source === 'FermDB' || p.source === 'Dairy inventory';
    const suffix = ' · ' + p.sourceUrl;
    const restore = inventory && !p.citation.endsWith(suffix);
    if (!restore && !p.maghreb && !p.maghrebNotes) return f;
    const properties = { ...p };
    if (restore) properties.citation += suffix;
    if (p.maghreb) properties.maghreb = expand(p.maghreb);
    if (p.maghrebNotes) properties.maghrebNotes = p.maghrebNotes.map(expand);
    return { ...f, properties };
  });
}
