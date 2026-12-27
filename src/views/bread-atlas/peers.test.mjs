// node --test src/views/bread-atlas/peers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { peers } from './peers.ts';

function foods(slug) {
  const file = new URL('../../../public/data/' + slug + '.geojson', import.meta.url);
  const { features } = JSON.parse(readFileSync(file, 'utf8'));
  return new Map(features.map(({ properties: p }) => [p.foodId, p.foodName]));
}

const bread = foods('bread-atlas');
for (const peer of peers) {
  test('related foods for ' + peer.slug, () => {
    for (const id of peer.foods) assert.ok(bread.has(id), id);
    if (!existsSync(new URL('../' + peer.slug + '/view.ts', import.meta.url))) return;
    const target = foods(peer.slug);
    assert.deepEqual(peer.foods, [...bread.keys()].filter(id => target.has(id)).sort());
    for (const id of peer.foods) assert.equal(bread.get(id), target.get(id), id);
  });
}
