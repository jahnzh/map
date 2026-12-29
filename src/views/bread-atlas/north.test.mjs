import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { predicate } from './index.ts';
import { regionalLinks } from '../../lib/atlas-evidence.ts';

const read = file => JSON.parse(readFileSync(new URL('../../../public/data/' + file, import.meta.url)));
const breads = read('bread-atlas.geojson').features;
const byId = new Map(breads.map(f => [f.id, f.properties]));
const rows = breads.filter(f => f.properties.north);

test('northern forms, family links and scoped additions', () => {
  assert.equal(rows.length, 46);
  assert.deepEqual(rows.filter(f => f.properties.north.id !== f.id).map(f => f.id),
    ['world-lefse', 'next-basler-brot']);
  for (const f of rows) {
    const p = f.properties, e = p.north;
    assert.equal(p.foodId, e.foodId);
    if (e.id === f.id) assert.equal(!!f.geometry, !!e.display);
    else assert.ok(!e.display);
    if (p.parentId) assert.ok(breads.some(b => b.properties.foodId === p.parentId));
    for (const query of [e.name, ...e.aliases, e.locality, e.region].filter(Boolean))
      assert.ok(predicate({ query })(p), query);
  }
  for (const id of ['world-lefse', 'world-rieska']) assert.equal(byId.get(id).entry, 'family');
  assert.ok(byId.get('next-basler-brot').breadWiki);
  for (const [query, expected] of [
    ['Basler Laibli', ['basler-brot']], ['Maitorieska', ['fi-ohrarieska']],
    ['chalapulla', ['challah']], ['Spitzweck', ['de-kipf', 'de-zipfelwecken']],
  ]) assert.deepEqual(breads.filter(f => predicate({ query })(f.properties)).map(f => f.properties.foodId), expected);
});

test('separate Finnish, Wikimedia and isolated Swedish facts with individual notices', () => {
  for (const [rights, count] of [['facts', 2], ['wiki', 30], ['heritage', 14]]) {
    const file = read('bread-atlas-north-' + rights + '.json');
    assert.equal(file.length, count);
    for (const { recordId, evidence: e } of file) {
      const p = byId.get(recordId);
      assert.deepEqual(e, p.north);
      const [c] = e.citations, links = regionalLinks(e);
      assert.equal(c.rights, rights);
      assert.ok(links.some(l => l.url === c.articleUrl && l.label.includes(c.credit)));
      assert.ok(links.some(l => l.label.includes(c.changes)));
      if (rights === 'facts') {
        assert.ok(!p.licenseUrl && !c.licenseUrl);
        assert.match(c.credit, /Levande kulturarv, Institutet för språk och folkminnen/);
        assert.ok(links.some(l => l.url === c.termsUrl));
        assert.ok(links.some(l => l.label.includes(c.edition) && l.label.includes('Individual facts')));
      } else {
        assert.equal(c.license, rights === 'wiki' ? 'CC BY-SA 4.0' : 'CC BY 4.0');
        for (const url of [c.history, c.revisionUrl, c.licenseUrl]) assert.ok(links.some(l => l.url === url));
        if (e.foodId === 'challah') assert.match(c.credit, /Shani Armon.*WIZO Finland.*Fruntta/);
      }
    }
  }
});
