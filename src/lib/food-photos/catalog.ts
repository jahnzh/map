export interface Photo {
  id: string;
  foodId: string;
  alt: string;
  title: string;
  author: string;
  authorUrl?: string;
  adjacentCredit?: boolean;
  source: string;
  license: string;
  licenseUrl: string;
  changes: string;
  records: string[];
  example?: string;
  contain?: boolean;
}

export interface Subject {
  foodId: string;
  foodName: string;
  id?: string;
  recordId?: string;
  noteOnly?: boolean;
  designation?: boolean;
  nondairy?: { action: string };
  kind?: string;
  city?: string;
  place?: string;
}

export function key(row: Subject) {
  return row.recordId ? 'fermentation/' + row.recordId : 'bread/' + row.id;
}

// Explicit record membership keeps new varieties, venues and enrichments out
// until reviewed. A different photo can own any subset of a food's records.
export function catalog(photos: Photo[]) {
  const records = new Map<string, Photo>();
  for (const photo of photos) for (const id of photo.records) {
    if (records.has(id)) throw new Error('Conflicting photo for ' + id);
    records.set(id, photo);
  }
  return (row: Subject) => {
    const photo = records.get(key(row));
    if (row.noteOnly || !photo || photo.foodId !== row.foodId || row.designation || row.kind === 'product' || row.nondairy?.action === 'enrich') return;
    return photo;
  };
}
