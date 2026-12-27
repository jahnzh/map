// node --test src/views/drowned-world/model.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { width, height, levelAt, stepAt, minimum, maximum, indexAt, waterTable } from './model.ts';

// Pin uncompressed cells so differences in zlib versions are harmless.
const expected = {
  south: '949d7838907420e972fd596861637186ffba4a4615fb85ff51249a63e98fb977',
  north: '80b5a571dfefb26147bad92dfb14fa0f8b15bb79b29115beef144b31a7c46c35',
};
const grid = new Int16Array(width * height);
for (const [i, name] of ['south', 'north'].entries()) {
  const path = new URL(`../../../public/data/drowned-world/${name}.json`, import.meta.url);
  const file = readFileSync(path);
  assert.ok(file.length <= 3_000_000);
  const bytes = inflateSync(Buffer.from(JSON.parse(file), 'base64'));
  assert.equal(bytes.length, grid.length);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected[name]);
  grid.set(new Int16Array(bytes.buffer, bytes.byteOffset, grid.length / 2), i * grid.length / 2);
}

test('nonlinear scale reaches both endpoints and round trips every metre', () => {
  assert.equal(levelAt(-400), minimum);
  assert.equal(levelAt(400), maximum);
  for (let m = minimum; m <= maximum; m++) {
    assert.equal(levelAt(stepAt(m)), m);
    if (m > minimum) assert.ok(stepAt(m) > stepAt(m - 1));
    if (Math.abs(m) <= 200) assert.equal(stepAt(m), m);
  }
});

test('world wraps across the date line and covers both poles', () => {
  assert.equal(indexAt(-180, -90), 0);
  assert.equal(indexAt(179.999, 90), grid.length - 1);
  assert.equal(indexAt(180, 0), indexAt(-180, 0));
  assert.equal(indexAt(189, 65), indexAt(-171, 65));
  for (const [lng, lat, expected] of [[3,54,-40],[-171,65,-43],[107,1,-63],[-44,26,-3109],
    [90,32,4783],[-150,0,-4474],[0,-89,2652]]) {
    assert.equal(grid[indexAt(lng, lat)], expected);
  }
});

test('areas are monotone, total 100%, and agree with independent cosine weighting', () => {
  const water = waterTable(grid);
  assert.equal(water(minimum), 0);
  assert.equal(water(maximum), 100);
  for (let m = minimum + 1; m <= maximum; m++) {
    assert.ok(water(m) >= water(m - 1));
    const hundredths = Math.round(water(m) * 100);
    assert.equal(hundredths + Math.round((100 - hundredths / 100) * 100), 10000);
  }
  let wet = 0, total = 0;
  for (let i = 0; i < grid.length; i++) {
    const weight = Math.cos(((Math.floor(i / width) + .5) / height - .5) * Math.PI);
    if (grid[i] <= 0) wet += weight;
    total += weight;
  }
  assert.ok(Math.abs(water(0) - 100 * wet / total) < 1e-7);
  assert.equal(water(0).toFixed(2), '71.01');
  assert.equal(water(-120).toFixed(2), '66.68');
});
