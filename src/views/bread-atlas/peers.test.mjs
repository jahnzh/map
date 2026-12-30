// node --test src/views/bread-atlas/peers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { peers, optional } from './peers.ts';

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
    const live = peer.foods.filter(id => !optional.includes(id) || (target.has(id) && bread.has(id)));
    assert.deepEqual(live, [...bread.keys()].filter(id => target.has(id) &&
      // National coverage cannot establish the specific Laterza or Tashkent association.
      !(peer.slug === 'fermentation-atlas' && ['pane-di-laterza', 'obi-non'].includes(id))).sort());
    for (const id of live) assert.equal(bread.get(id), target.get(id), id);
  });
}
