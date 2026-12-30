// node --test src/views/microbial-world-of-food/navigation.test.mjs (Node 24)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { entryFood, related, slug } from './atlas.ts';

const path = view => new URL('../../../public/data/' + view + '.geojson', import.meta.url);
const rows = view => JSON.parse(readFileSync(path(view), 'utf8')).features;
const entries = rows(slug);
const foods = new Map(entries.map(({properties: p}) => [p.foodId, p.foodName]));
const additions = {
  agadagidi: ['Agadagidi', 'Nigeria'],
  bushera: ['Bushera', 'Uganda'],
  champus: ['Champús', 'Ecuador'],
  hussuwa: ['Hussuwa', 'Sudan'],
  mahewu: ['Mahewu', 'South Africa'],
  nunu: ['Nunu', 'Nigeria'],
};
const search = '?view=' + slug + '&food=kisra';

test('only an explicit initial selection can focus a record, once per page', () => {
  const take = entryFood(search);
  assert.equal(take(entries, search).properties.foodName, 'Kisra');
  assert.equal(take(entries, search), undefined); // style reload or return to the view
  assert.equal(entryFood(search)(entries, '?view=' + slug), undefined);
  assert.equal(entryFood('?view=bread-atlas&food=kisra')(entries, search), undefined);
  for (const id of ['', 'stale', 'Kisra']) {
    const invalid = '?view=' + slug + '&food=' + id;
    assert.equal(entryFood(invalid)(entries, invalid), undefined);
  }
});

const bread = ['injera', 'kisra', 'rye-sourdough', 'sourdough'];
const shared = {
  'bread-atlas': bread,
  'fermentation-atlas': [
    ...bread, ...Object.keys(additions), 'chicha-de-jora', 'kefir', 'kimchi', 'kinema', 'miso', 'pozol', 'tempeh', 'yogurt',
  ],
};

test('destinations cover every geographically compatible shared food', () => {
  for (const [view, ids] of Object.entries(shared)) {
    // Also check the actual sibling snapshots when all views are installed.
    if (existsSync(path(view))) {
      const sibling = new Map(rows(view).map(({properties: p}) => [p.foodId, p.foodName]));
      assert.deepEqual(new Set([...foods.keys()].filter(id => sibling.has(id))), new Set(view === 'fermentation-atlas' ? [...ids, 'cacao', 'palm-wine'] : ids));
      for (const id of ids) assert.equal(sibling.get(id), foods.get(id));
    }
  }
});

test('return links replace stale filters and preserve the base', () => {
  for (const base of ['https://example.org/', 'https://example.org/map/']) {
    for (const id of foods.keys()) {
      const expected = Object.entries(shared).filter(([, ids]) => ids.includes(id))
        .map(([view]) => base + '?view=' + view + '&food=' + id);
      const stale = new URL('?view=' + slug + '&food=kisra&food=stale&organism=old&record=old', base);
      assert.deepEqual(related(id, stale).map(link => link.url), expected);
    }
  }
});

test('each new return link preserves the canonical name and includes the evidence country', () => {
  const traditions = rows('fermentation-atlas');
  for (const [id, [name, country]] of Object.entries(additions)) {
    const initial = '?view=' + slug + '&food=' + id;
    const source = entryFood(initial)(entries, initial).properties;
    assert.deepEqual([source.foodName, source.country], [name, country]);
    const [link] = related(source.foodId, new URL('https://example.org/map/'));
    const params = new URL(link.url).searchParams;
    assert.equal(params.get('view'), 'fermentation-atlas');
    assert.deepEqual(params.getAll('food'), [id]);
    const hits = traditions.filter(({properties: p}) => p.foodId === params.get('food'));
    assert.ok(hits.length, `Missing Fermentation food: ${id}`);
    assert.deepEqual(new Set(hits.map(({properties: p}) => p.foodName)), new Set([name]), id);
    assert.ok(hits.some(({properties: p}) => p.place === source.country),
      `Missing Fermentation destination for ${id} in ${source.country}`);
  }
});

test('Colombian cacao samples have no island destination', () => {
  const initial = '?view=' + slug + '&food=cacao';
  const source = entryFood(initial)(entries, initial);
  assert.deepEqual([source.id, source.properties.country], ['beans', 'Colombia']);
  assert.deepEqual(related('cacao', new URL('https://example.org/map/')), []);
});
