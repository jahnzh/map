// node --test src/views/bread-atlas/peers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { peers, optional, maghreb } from './peers.ts';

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
      !(peer.slug === 'fermentation-atlas' && ['pane-di-laterza', 'obi-non', 'kesra'].includes(id))).sort());
    for (const id of live) if (!maghreb.includes(id)) assert.equal(bread.get(id), target.get(id), id);
  });
}

test('only reviewed national Maghreb pairs permit bilingual links in both directions', async () => {
  const { foodLanding } = await import('./index.ts');
  const { breadPeer, sameAssociation } = await import('../../lib/atlas-evidence.ts');
  const rows = JSON.parse(readFileSync(new URL('../../../public/data/bread-atlas.geojson', import.meta.url))).features;
  for (const [foodId, recordId, country] of [['baghrir','dz-baghrir','DZ'], ['matloue','dz-matloue','DZ'],
    ['khobz-eddar','dz-eddar','DZ'], ['batbout','ma-batbout','MA'], ['kesra','dz-kesra','DZ'], ['baghrir','ma-baghrir','MA']]) {
    const b = rows.find(f => f.properties.foodId === foodId).properties;
    const e = { id:recordId, foodId, country, placeRole:'culinary listing', precision:'country', region:'', locality:'' };
    const f = { recordId, foodId, country, place:b.city, precision:'country', maghreb:e, foodName:'alternate' };
    if (maghreb.includes(foodId)) {
      const other = { properties: { ...b, id: 'other' } };
      assert.equal(foodLanding([other, ...rows],foodId).properties,b);
      assert.equal(foodLanding([other],foodId),undefined);
    }
    for (const match of [breadPeer, sameAssociation]) {
      assert.equal(match(b, f), !['dz-kesra','ma-baghrir'].includes(recordId), recordId);
      for (const change of [{country:'XX'}, {recordId:'other'}, {maghreb:undefined},
        {maghreb:{...e, id:'other'}}, {maghreb:{...e, region:'other'}}, {maghreb:{...e, placeRole:'sales'}}]) assert.ok(!match(b, {...f,...change}));
      for (const change of [{id:'other'}, {country:'XXX'}, {precision:'region'}, {breadWiki:{...b.breadWiki, id:'other'}}]) assert.ok(!match({...b,...change}, f));
    }
  }
});
