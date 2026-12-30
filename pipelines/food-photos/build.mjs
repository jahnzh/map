// Run from repository root. ledger.json pins reviewed bytes, dates, crops,
// association IDs, source pages and derivative licences. No automatic matches.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import photos from './ledger.json' with { type: 'json' };

sharp.concurrency(1);
sharp.cache(false);
const cache = process.env.PHOTO_CACHE;
if (!cache) throw new Error('Set PHOTO_CACHE to a private source directory outside the repository');
const output = 'public/food-photos';
await mkdir(cache, { recursive: true });
await mkdir(output, { recursive: true });

async function source({ download, sha256 }) {
  const path = join(cache, sha256);
  let bytes;
  try {
    bytes = await readFile(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await new Promise(resolve => setTimeout(resolve, 1100));
    const response = await fetch(download, { headers: { 'User-Agent': 'AtlasPhotos/1.0 (https://github.com/jahnzh/map)' } });
    if (!response.ok) throw new Error(download + ' ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw new Error('Source changed. Review before replacing ' + download);
  }
  await writeFile(path, bytes, { flag: 'wx' }).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  return bytes;
}

const ids = process.argv.slice(2);
const batch = photos.filter(p => !ids.length || ids.includes(p.foodId));
if (!batch.length) throw new Error('No matching photos');
for (const photo of batch) {
  const image = sharp(await source(photo)).autoOrient();
  if (photo.crop) image.extract(photo.crop);
  for (const [size, width, height, quality] of [
    ['thumb', 192, 136, 74], ['panel', 600, 480, 80], ['large', 1000, 1100, 84],
  ]) {
    const dest = join(output, photo.id + '-' + size + '.webp');
    const thumb = size === 'thumb';
    const result = await image.clone().resize({
      width, height, fit: thumb && !photo.contain ? 'cover' : 'inside', withoutEnlargement: true,
    }).webp({ quality }).toBuffer();
    await writeFile(dest + '.tmp', result);
    await rename(dest + '.tmp', dest);
  }
}
console.log('Prepared', batch.length, 'photographs');
