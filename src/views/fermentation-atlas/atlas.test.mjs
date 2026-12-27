// node --test src/views/fermentation-atlas/atlas.test.mjs (Node 24)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clearFood, deepLink, matches, relatedFoods, requestedFood, reset } from './atlas.ts';

const { features } = JSON.parse(readFileSync(new URL('../../../public/data/fermentation-atlas.geojson', import.meta.url)));
function navigate(food, view = 'fermentation-atlas') {
  globalThis.location = new URL(`https://example.org/map/?view=${view}&tag=one&food=${food}&tag=two#map`);
  globalThis.history = {
    state: { keep: true },
    replaceState(state, _, url) {
      assert.equal(state, this.state);
      globalThis.location = url;
    },
  };
  return requestedFood(location.searchParams);
}

test('initial invalid, empty and ambiguous IDs are removed before interaction', () => {
  for (const value of ['bad-id', '', 'injera&food=kimchi']) {
    assert.equal(deepLink(features, navigate(value)), undefined);
    assert.equal(location.href, 'https://example.org/map/?view=fermentation-atlas&tag=one&tag=two#map');
    assert.equal(deepLink(features, requestedFood(location.searchParams)), undefined);
  }
});

test('style reload retains valid focus and clearing leaves other URL state alone', () => {
  const id = navigate('injera');
  assert.equal(deepLink(features, id).properties.foodName, 'Injera');
  assert.equal(matches(features, { ...reset, food: id }).length, 2);
  clearFood(id);
  assert.equal(deepLink(features, id).properties.foodId, 'injera');
  clearFood();
  assert.equal(location.href, 'https://example.org/map/?view=fermentation-atlas&tag=one&tag=two#map');
  assert.equal(deepLink(features, id), undefined);
});

test('switching views discards our outgoing filter and rejects inherited IDs', () => {
  const id = navigate('injera');
  navigate('kimchi', 'microbial-world-of-food');
  clearFood(id);
  assert.equal(location.searchParams.get('food'), 'kimchi');
  const other = navigate('injera', 'bread-atlas');
  clearFood(id);
  assert.equal(location.searchParams.has('food'), false);
  navigate('injera');
  assert.equal(deepLink(features, other), undefined);
  assert.equal(location.searchParams.has('food'), false);
});

test('only link to documented sibling records, including individually catalogued rye breads', () => {
  const targets = ['rye-sourdough', 'pumpernickel', 'borodinsky'].map(foodId => ({ properties: { foodId } }));
  const entries = features.filter(f => f.properties.foodId === 'rye-sourdough');
  const links = entries.map(f => relatedFoods('bread-atlas', f.properties, targets).map(t => t.foodId));
  assert.deepEqual(links, [['rye-sourdough'], ['rye-sourdough', 'pumpernickel'], ['rye-sourdough', 'borodinsky']]);
  assert.deepEqual(relatedFoods('bread-atlas', entries[1].properties, []), []);
  assert.deepEqual(relatedFoods('microbial-world-of-food', entries[2].properties, targets).map(t => t.foodId), ['rye-sourdough']);
});
