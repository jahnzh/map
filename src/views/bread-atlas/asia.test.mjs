import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { markers, predicate } from './index.ts';
import { paired } from './peers.ts';
import { regionalLinks, sameAssociation } from '../../lib/atlas-evidence.ts';
import { camera, groupSites, matches, relatedFoods, deepLink } from '../fermentation-atlas/atlas.ts';

function snapshot(atlas) {
  const url = new URL('../../../public/data/' + atlas + '-atlas.geojson', import.meta.url);
  return JSON.parse(readFileSync(url)).features;
}
const bread = snapshot('bread');
const ferment = snapshot('fermentation');

test('every Asian name, spelling and regional label finds its record even without geometry', () => {
  let unmapped = 0;
  for (const rows of [bread, ferment]) {
    const records = rows.filter(f => f.properties.asia);
    for (const entry of records) {
      const p = entry.properties;
      const e = p.asia;
      for (const query of [e.foodId, e.name, ...e.aliases, e.region, e.locality].filter(Boolean)) {
        if (rows === bread) assert.ok(predicate({ query })(p), query);
        else assert.deepEqual(matches([entry], { query }), [entry], query);
      }
      const links = regionalLinks(e);
      for (const c of e.citations) {
        assert.ok(links.some(l => l.url === c.articleUrl && l.label.includes(c.credit) && (!c.locator || l.label.includes(c.locator))));
        assert.ok(links.some(l => l.url === c.licenseUrl && l.label.includes(c.changes)));
        if (c.revision) assert.ok(links.some(l => l.url === c.revisionUrl));
      }
      if (!e.display) unmapped++;
      if (!entry.geometry) {
        assert.equal(markers([entry], 3).length, 0);
        assert.equal(groupSites([entry]).size, 0);
        assert.equal(camera(entry), undefined);
      }
    }
  }
  assert.equal(unmapped, 83 + 3 + 2 + 24);
});

test('both endpoints must match the documented geography, including Nepal and Odisha', () => {
  for (const foodId of paired) {
    const b = bread.find(f => f.properties.foodId === foodId).properties;
    const candidates = ferment.filter(f => f.properties.foodId === foodId);
    const hits = candidates.filter(f => sameAssociation(b, f.properties));
    assert.equal(hits.length, 1, foodId);
    const p = hits[0].properties;
    assert.equal(b.foodName, p.foodName);
    assert.equal(relatedFoods('bread-atlas', p, bread)[0].foodId, foodId);
    assert.ok(!sameAssociation({ ...b, asia: { ...b.asia, country: 'XX' } }, p));
    assert.ok(!sameAssociation(b, { ...p, recordId: 'other' }));
    globalThis.location = new URL('https://example.org/map/?view=fermentation-atlas&food=' + foodId);
    assert.equal(deepLink(ferment, foodId), hits[0]);
  }
  for (const foodId of ['puto', 'palappam']) {
    assert.ok(!bread.some(f => f.properties.foodId === foodId));
    assert.ok(!sameAssociation({ foodId }, { foodId }));
  }
  const india = ferment.find(f => f.id === 'selroti-in');
  assert.deepEqual(relatedFoods('bread-atlas', india.properties, bread), []);
});

test('sources without a separate terms page keep their notices on the source link', () => {
  const articleUrl = 'https://example.org/item';
  const links = regionalLinks({ citations: [{ articleUrl, sourceUrl: articleUrl, roles: ['name'],
    credit: 'Example', title: 'Source', changes: 'Selected facts', license: 'No grant', licenseUrl: '' }] });
  assert.equal(links.length, 1);
  assert.equal(links[0].url, articleUrl);
  assert.match(links[0].label, /No grant · Selected facts/);
});

test('seven scoped food matches enrich existing records without duplicate insertions', () => {
  const pairs = { naem: 'nham-th', dadiah: 'dadih-id', 'brem-madiun': 'brem-id-madiun-indonesia',
    cencaluk: 'cincalok-my', 'chou-doufu': 'stinky-tofu-cn', jeungpyeon: 'kichudok-kr', shubat: 'chal-kz' };
  for (const [input, target] of Object.entries(pairs)) {
    assert.ok(!ferment.some(f => f.properties.foodId === input));
    assert.deepEqual(ferment.filter(f => f.properties.asia?.foodId === input).map(f => f.id), [target]);
    globalThis.location = new URL('https://example.org/map/?view=fermentation-atlas&food=' + input);
    assert.equal(deepLink(ferment, input).id, target);
  }
});

test('study scope stays local and supplementary labels are searchable', () => {
  for (const key of ['khambir', 'bhatooru', 'siddu']) {
    const b = bread.find(f => f.properties.foodId === key).properties;
    const p = ferment.find(f => f.properties.foodId === key).properties;
    assert.ok(!sameAssociation(b, { ...p, asia: { ...p.asia, placeRole: 'regional' } }));
  }
  const siddu = bread.find(f => f.properties.foodId === 'siddu').properties;
  assert.ok(predicate({ query: 'सिड्डू' })(siddu));
  assert.equal(siddu.language, 'und');
  assert.equal(siddu.asia.relatedScope, 'Kullu');
  for (const [food, query] of [['zao', 'Zou'], ['moiya-pangsung', 'pansung']]) {
    const f = ferment.find(r => r.properties.foodId === food);
    assert.deepEqual(matches([f], { query }), [f]);
  }
});
