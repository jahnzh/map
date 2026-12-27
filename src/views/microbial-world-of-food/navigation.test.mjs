// node --test src/views/microbial-world-of-food/navigation.test.mjs (Node 24)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { entryFood, related, slug } from './atlas.ts';

const path = view => new URL('../../../public/data/' + view + '.geojson', import.meta.url);
const rows = view => JSON.parse(readFileSync(path(view), 'utf8')).features;
const entries = rows(slug);
const foods = new Map(entries.map(({properties: p}) => [p.foodId, p.foodName]));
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

test('sibling URLs preserve the base and cover every shared food', () => {
  const bread = ['injera', 'kisra', 'rye-sourdough', 'sourdough'];
  const shared = {
    'bread-atlas': bread,
    'fermentation-atlas': [...bread, 'chicha-de-jora', 'kefir', 'kimchi', 'kinema', 'miso', 'pozol', 'tempeh', 'yogurt'],
  };
  for (const [view, ids] of Object.entries(shared)) {
    // Also check the actual sibling snapshots when all views are installed.
    if (existsSync(path(view))) {
      const sibling = new Map(rows(view).map(({properties: p}) => [p.foodId, p.foodName]));
      assert.deepEqual(new Set([...foods.keys()].filter(id => sibling.has(id))), new Set(ids));
      for (const id of ids) assert.equal(sibling.get(id), foods.get(id));
    }
  }
  for (const base of ['https://example.org/', 'https://example.org/map/']) {
    for (const id of foods.keys()) {
      const expected = Object.entries(shared).filter(([, ids]) => ids.includes(id))
        .map(([view]) => base + '?view=' + view + '&food=' + id);
      assert.deepEqual(related(id, new URL(base)).map(link => link.url), expected);
    }
  }
});
