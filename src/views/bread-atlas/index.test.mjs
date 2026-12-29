import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { markers, predicate, reset, keys, value } from './index.ts';
import { peers } from './peers.ts';

const file = (suffix) => JSON.parse(readFileSync(new URL('../../../public/data/bread-atlas' + suffix, import.meta.url)));
const features = Array.from({ length: file('.json').parts }, (_, i) => file((i ? '-' + i : '') + '.geojson').features).flat();
const rows = features.map(f => f.properties);

test('worldwide, accent-insensitive and native queries', () => {
  for (const [query, id] of [
    ['ሕምባሻ', 'himbasha'], ['馒头', 'mantou'], ['あんパン', 'anpan'], ['烧饼', 'shaobing'],
    ['pao de queijo', 'pao-de-queijo'], ['flatbrod', 'flatbrod'], ['Eritrea injera', 'injera'],
    ['pan de flauta', 'pan-de-agua'], ['تافتان', 'taftan'], ['Torta frita', 'sopaipilla'],
  ]) assert.ok(rows.filter(predicate({ query })).some(row => row.foodId === id), query);
  assert.equal(rows.filter(predicate({ query: 'zzzzzznonesuch' })).length, 0);
  assert.equal(rows.filter(predicate(reset)).length, rows.length);
});

test('native spelling distinguishes vowel signs and voicing while accepting canonical equivalents', () => {
  const ids = query => rows.filter(predicate({ query })).map(row => row.foodId);
  for (const query of ['पूरी', 'पूड़ी', 'पू\u095cी']) {
    assert.deepEqual(ids(query), ['puri'], query);
  }
  assert.deepEqual(ids('परांठा'), ['paratha']);
  assert.deepEqual(ids('पुरणपोळी'), ['puran-poli']);
  for (const [name, different, id] of [
    ['লুচি', 'লুচী', 'luchi'],
    ['ಅಕ್ಕಿ ರೊಟ್ಟಿ', 'ಅಕ್ಕು ರೊಟ್ಟಿ', 'akki-rotti'],
    ['あんパン', 'あんハン', 'anpan'],
  ]) {
    assert.ok(ids(name).includes(id), name);
    assert.deepEqual(ids(name.normalize('NFD')), ids(name));
    assert.ok(!ids(different).includes(id), different);
  }
});

test('Latin aliases still match without accents, in either normalization form', () => {
  for (const [alias, plain, id] of [
    ['Jōḷada roṭṭi', 'jolada rotti', 'jolada-rotti'],
    ['casòun', 'CASOUN', 'it-crescione-romagnolo'],
  ]) {
    for (const query of [alias, alias.normalize('NFD'), plain]) {
      assert.ok(rows.filter(predicate({ query })).some(row => row.foodId === id), query);
    }
  }
});

test('no row hidden by defaults, old facets, or zoom-dependent groups', () => {
  for (const r of rows) {
    assert.ok(predicate({ food: r.foodId })(r));
    for (const k of keys) assert.ok(predicate({ [k]: value(r, k) })(r));
  }
  for (const zoom of [0, 1.6, 4.6, 12, 22]) {
    const hits = markers(features, zoom);
    const ids = hits.flatMap(f => f.properties.members.split(','));
    assert.deepEqual(ids.sort(), features.filter(f => f.geometry).map(f => f.id).sort());
    for (const { properties: { members, size } } of hits) {
      const group = rows.filter(predicate({ group: members }));
      assert.equal(group.length, size);
      if (size > 1) for (const r of group) {
        assert.ok(markers(features, zoom, r.id).some(m => m.properties.id === r.id));
      }
    }
  }
  assert.equal(rows.filter(predicate({ kind: 'Bakery' })).length, 3);
});

test('Fermentation launch IDs are stable and known to the link resolver', () => {
  const peer = peers.find(p => p.slug === 'fermentation-atlas');
  for (const [id, name] of [['mantou', 'Mantou'], ['naan', 'Naan'], ['appam', 'Appam'], ['ftira', 'Ftira']]) {
    assert.equal(rows.find(p => p.foodId === id).foodName, name);
    assert.ok(peer.foods.includes(id));
  }
});
