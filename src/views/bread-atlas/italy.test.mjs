import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { markers, predicate } from './index.ts';
import { regionalLinks } from '../../lib/atlas-evidence.ts';

const load = name => JSON.parse(readFileSync(new URL('../../../public/data/bread-atlas' + name, import.meta.url)));
const all = load('.geojson').features;
const rows = all.filter(f => f.properties.italy);
const prefix = 'europe-west-bread-it-';
const get = id => rows.find(f => f.id === prefix + id);
const search = query => all.filter(f => predicate({ query })(f.properties)).map(f => f.id);

test('Italian associations retain their own aliases, parents and status', () => {
  assert.equal(rows.length, 19);
  assert.equal(new Set(rows.map(f => f.properties.foodId)).size, 18);
  const sfincione = rows.filter(f => f.properties.foodId === 'it-sfincione');
  assert.deepEqual(sfincione.map(f => f.properties.foodName), ['Sfincione', 'Sfincione']);
  assert.ok(sfincione.every(f => !f.properties.parentId));
  assert.equal(get('sfincione-agrigentino').properties.italy.associationOnly, true);
  assert.equal(get('sfincione-agrigentino').properties.localName, "Sfincione dell'Agrigentino");
  assert.equal(get('sfincione-di-bagheria').properties.parentId, get('sfincione').properties.foodId);
  assert.equal(rows.filter(f => f.properties.parentId === 'focaccia').length, 4);
  const history = get('marsigliese');
  assert.equal(history.properties.italy.historical, true);
  assert.equal(history.properties.italy.currentMakerEligible, false);
  assert.ok(!history.properties.bakery && !predicate({ kind: 'Bakery' })(history.properties));
  for (const id of ['marocca-di-casola', 'marsigliese', 'maritozzo']) assert.equal(get(id).geometry, null);
  assert.equal(get('marocca-di-casola').properties.italy.region, '');
  assert.equal(get('piata').properties.italy.sense, 'sweet');
  assert.deepEqual(get('scaccia').properties.italy.aliases, []);
  for (const [alias, id] of [
    ['gnoch al fóren', 'gnocco-al-forno'], ['pistoccu', 'pistocu'],
    ['sfinciuni', 'sfincione'], ['spinciuni', 'sfincione'],
    ["vastedda 'nfigghiulata", 'vastedda-cu-sammucu'], ['marocca', 'marocca-di-casola'],
    ['schizzotto', 'schissotto'],
  ]) {
    assert.deepEqual(search(alias), [prefix + id]);
    assert.ok(get(id).properties.italy.scopedAliases.some(a => a.alias === alias && a.scope));
  }
});

test('municipal evidence stays separate from the Italian Wikipedia collection', () => {
  for (const [unit, count, license] of [['by-sa', 18, 'CC BY-SA 4.0'], ['by', 1, 'CC BY 4.0']]) {
    const download = load('-italy-' + unit + '.json');
    assert.equal(download.length, count);
    assert.equal(new Set(download.map(d => d.recordId)).size, count);
    for (const { recordId, evidence: e } of download) {
      const f = rows.find(r => r.id === recordId);
      assert.deepEqual(f.properties.italy, e);
      assert.equal(!!f.geometry, !!e.display);
      if (!f.geometry) {
        assert.equal(markers([f], 3).length, 0);
        assert.ok(!f.properties.coordinateUrl);
      }
      for (const query of [e.name, e.locality, e.region].filter(Boolean)) assert.ok(search(query).includes(recordId));
      const [c] = e.citations;
      const links = regionalLinks(e);
      assert.equal(c.license, license);
      assert.ok(links.some(l => l.url === c.articleUrl && l.label.includes(c.credit)));
      assert.ok(links.some(l => l.url === c.licenseUrl && l.label.includes(c.changes)));
      assert.ok(links.some(l => l.url === c.termsUrl));
      if (unit === 'by') {
        assert.equal(e.foodId, 'it-vastedda-cu-sammucu');
        assert.match(c.credit, /Città di Troina/);
        assert.match(c.edition, /2026-05-21 17:48/);
        assert.equal(c.revisionUrl, '');
      } else {
        assert.ok(links.some(l => l.url === c.history));
        assert.ok(links.some(l => l.url === c.revisionUrl));
      }
    }
  }
});
