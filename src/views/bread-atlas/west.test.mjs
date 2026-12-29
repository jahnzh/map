import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { predicate } from './index.ts';
import { western } from './peers.ts';
import { regionalLinks, sameAssociation } from '../../lib/atlas-evidence.ts';
import { relatedFoods, matches, deepLink } from '../fermentation-atlas/atlas.ts';

function snapshot(slug) {
  return JSON.parse(readFileSync(new URL('../../../public/data/' + slug + '-atlas.geojson', import.meta.url))).features;
}
const breads = snapshot('bread');
const ferment = snapshot('fermentation');

test('every regional alias and named scope finds its food with or without a pin', () => {
  for (const rows of [breads, ferment]) {
    for (const entry of rows) {
      const p = entry.properties;
      const e = p.west;
      if (!e) continue;
      for (const query of [e.name, ...e.aliases, e.locality, e.region].filter(Boolean)) {
        assert.ok(rows === breads ? predicate({ query })(p) : matches([entry], {query}).length, query);
      }
      const links = regionalLinks(e);
      assert.ok(links.every(l => l.url.startsWith('https://')));
      for (const c of e.citations) {
        assert.ok(links.some(l => l.url === c.articleUrl && l.label.includes(c.credit)));
        assert.ok(links.some(l => l.url === (c.licenseUrl || c.articleUrl) && l.label.includes(c.changes)));
        if (c.revision) assert.ok(links.some(l => l.url === c.revisionUrl));
      }
    }
  }
  assert.deepEqual(matches(ferment, {query: 'Ebbelwoi'}).map(f => f.properties.country), ['DE']);
  assert.deepEqual(matches(ferment, {query: 'Keeszwergla'}).map(f => f.properties.foodId), ['de-quarkla']);
  assert.equal(breads.filter(f => predicate({query: 'Schrippe'})(f.properties)).length, 0);
});

test('western peers require matching evidence geography and a live target', () => {
  for (const id of [...western, 'ftira']) {
    const bread = breads.find(f => f.properties.foodId === id);
    const targets = ferment.filter(f => sameAssociation(bread.properties, f.properties));
    assert.equal(targets.length, 1, id);
    const [target] = targets;
    const p = target.properties;
    assert.deepEqual(relatedFoods('bread-atlas', p, breads).map(r => r.foodId), [id]);
    assert.equal(sameAssociation(bread.properties, {...p, west: {...p.west, region:'Elsewhere'}}), false);
    globalThis.location = new URL('https://example.org/map/?view=fermentation-atlas&food=' + id);
    assert.equal(deepLink(ferment, id).id, target.id);
  }
});
