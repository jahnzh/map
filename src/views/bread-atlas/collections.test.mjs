import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { predicate } from './index.ts';
import { sameAssociation, regionalLinks } from '../../lib/atlas-evidence.ts';
import { relatedFoods } from '../fermentation-atlas/atlas.ts';

const read = file => JSON.parse(readFileSync(new URL('../../../public/data/' + file, import.meta.url)));
const breads = read('bread-atlas.geojson').features;
test('world collections retain names, locations, credits and separate downloads', () => {
  for (const [prefix, count] of [['next', 43], ['south', 51]]) {
    const rows = breads.filter(f => f.id.startsWith(prefix + '-'));
    assert.equal(rows.length, count);
    const download = read('bread-atlas-' + prefix + '-wiki.json');
    assert.deepEqual(download, rows.map(({ id, properties: p }) =>
      ({ recordId: id, foodId: p.foodId, evidence: p.breadWiki })));
    for (const { properties: p, geometry } of rows) {
      const e = p.breadWiki;
      assert.equal(!!geometry, !!e.display);
      if (e.precision === 'country') assert.equal(geometry, null);
      for (const query of [e.name, ...e.aliases, e.locality, e.region].filter(Boolean))
        assert.ok(predicate({ query })(p), query);
      const links = regionalLinks(e);
      for (const c of e.citations) {
        assert.ok(links.some(l => l.url === c.articleUrl && l.label.includes(c.credit)));
        if (c.revision) assert.ok(links.some(l => l.url === c.revisionUrl));
        assert.ok(links.some(l => l.url === (c.licenseUrl || c.articleUrl) && l.label.includes(c.changes)));
      }
    }
  }
  const swiss = breads.filter(f => predicate({ query: 'pain de seigle valaisan' })(f.properties));
  assert.equal(swiss.length, 1);
  assert.equal(swiss[0].properties.west.citations.length, 2);
  assert.equal(breads.filter(f => f.properties.foodId === 'casabe').length, 7);
  assert.equal(breads.find(f => predicate({ query: 'Kasav' })(f.properties)).properties.foodId, 'casabe');
});

test('only the Somali Lahoh association links in both directions', () => {
  const food = read('fermentation-atlas.geojson').features.find(f => f.properties.foodId === 'lahoh').properties;
  const rows = breads.filter(f => f.properties.foodId === 'lahoh');
  assert.deepEqual(rows.map(r => [r.id, sameAssociation(r.properties, food)]),
    [['lahoh-som', true], ['south-dj-lahoh', false]]);
  assert.equal(relatedFoods('bread-atlas', food, rows).length, 1);
  assert.deepEqual(relatedFoods('bread-atlas', food, rows.slice(1)), []);
});
