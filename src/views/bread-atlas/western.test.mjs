import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { predicate, displayName } from './index.ts';
import { peers } from './peers.ts';
import { regionalLinks } from '../../lib/atlas-evidence.ts';
import { catalog } from '../../lib/food-photos/catalog.ts';
import ledger from '../../../pipelines/food-photos/ledger.json' with { type: 'json' };

const load = file => JSON.parse(readFileSync(new URL('../../../public/data/bread-atlas' + file, import.meta.url)));
const all = load('.geojson').features;
const added = all.filter(f => f.properties.regional && f.id.startsWith('europe-west-bread-'));
const search = query => all.filter(f => predicate({ query })(f.properties)).map(f => f.id);
const props = id => added.find(f => f.id === 'europe-west-bread-' + id).properties;

test('Italian and Polish evidence stays local to each unpinned association', () => {
  const records = load('-western.json');
  const photo = catalog(ledger);
  assert.equal(added.length, 12);
  assert.equal(new Set(added.map(f => f.properties.foodId)).size, 10);
  assert.equal(records.length, added.length);
  assert.equal(new Set(records.map(r => r.evidence.citations[0].revision)).size, 8);
  assert.equal(records.flatMap(r => r.evidence.aliases).length, 7);
  assert.equal(records.filter(r => r.evidence.precision === 'region').length, 7);
  assert.equal(records.filter(r => r.evidence.associationOnly).length, 3);
  for (const { id, properties: p, geometry } of added) {
    const e = p.regional;
    assert.equal(geometry, null);
    assert.equal(p.coordinateUrl, undefined);
    assert.equal(e.display, undefined);
    assert.equal(photo(p), undefined);
    assert.ok(!peers.some(peer => peer.foods.includes(p.foodId)));
    assert.equal(displayName(p), e.name);
    assert.deepEqual(records.find(r => r.recordId === id), {recordId: id, foodId: p.foodId, evidence: e});
    assert.deepEqual(e.scopedAliases.map(a => a.alias), e.aliases);
    for (const alias of e.scopedAliases) {
      assert.ok(alias.scope);
      assert.deepEqual(search(alias.alias), [id]);
    }
    for (const q of [e.name, e.region, e.locality].filter(Boolean)) assert.ok(search(q).includes(id));
    const [c] = e.citations;
    assert.equal(c.license, 'CC BY-SA 4.0');
    assert.equal(c.retrievedOn, c.revision === '153906868' ? '2026-12-29' : '2026-12-30');
    assert.ok(c.credit && c.changes && c.locator);
    const links = regionalLinks(e);
    for (const url of [c.articleUrl, c.history, c.revisionUrl, c.termsUrl, c.licenseUrl])
      assert.ok(links.some(l => l.url === url));
  }
});

test('Sicilian, Sardinian and Savona food identities preserve their scope', () => {
  const a = props('it-cudduruni'), b = props('it-cudduruni-siracusa');
  assert.deepEqual(search('Cuḍḍuruni').sort(), [a.id, b.id].sort());
  for (const p of [a, b]) {
    assert.equal(p.foodId, 'it-cudduruni');
    assert.equal(p.parentId, 'focaccia');
  }
  assert.match(a.note, /hollows.*olives/);
  assert.match(b.note, /filled.*Lentini, Carlentini and Melilli/);
  assert.doesNotMatch(b.note, /potato/i);
  const legacy = all.filter(f => f.properties.west?.citations.some(c => c.revision === '153906868'));
  assert.equal(legacy.length, 3);
  for (const f of legacy)
    assert.equal(f.properties.west.citations[0].revisionUrl, 'https://it.wikipedia.org/w/index.php?oldid=153906868');
  const sardinia = added.filter(f => f.properties.foodId === 'farinata');
  assert.deepEqual(sardinia.map(f => displayName(f.properties)), ['Fainè', 'Fainò tabarchina']);
  assert.ok(sardinia.every(f => f.properties.foodName === 'Farinata' && f.properties.regional.associationOnly));
  assert.ok(catalog(ledger)(all.find(f => f.id === 'world-farinata').properties));
  assert.equal(props('it-farinata-bianca').foodId, 'it-farinata-bianca');
  assert.equal(props('it-farinata-bianca').parentId, undefined);
  assert.deepEqual(search('Koza prostynska'), [props('pl-koza-prostynska').id]);
});
