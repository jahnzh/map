import { dataUrl, fetchCachedJson } from '../../lib/view-types';
import { height, width, waterTable } from './model';

async function hemisphere(name: string) {
  const encoded = await fetchCachedJson<string>(dataUrl(`drowned-world/${name}.json`));
  const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  const buffer = await new Response(stream).arrayBuffer();
  if (buffer.byteLength !== width * height) throw new Error('Incomplete GEBCO grid');
  return new Int16Array(buffer);
}

async function load() {
  const [south, north] = await Promise.all(['south', 'north'].map(hemisphere));
  const grid = new Int16Array(width * height);
  grid.set(south);
  grid.set(north, south.length);
  return { grid, water: waterTable(grid) };
}

let pending: ReturnType<typeof load> | undefined;
export function relief() {
  return pending ??= load().catch(error => {
    pending = undefined;
    throw error;
  });
}
