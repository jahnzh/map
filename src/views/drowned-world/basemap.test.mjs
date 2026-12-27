import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hideBasemap } from './basemap.ts';

test('hide covered layers including labels, then restore only surviving layers', () => {
  const layers = [
    { id: 'land', type: 'fill' },
    { id: 'labels', type: 'symbol', visibility: 'visible' },
    { id: 'off', type: 'symbol', visibility: 'none' },
    { id: 'sky', type: 'background' },
    { id: 'roads', type: 'line' },
    { id: 'places', type: 'symbol' },
  ];
  const current = new Map(layers.map(layer => [layer.id, layer]));
  const changes = [];
  const restore = hideBasemap({
    getLayer: id => current.get(id),
    getLayoutProperty: id => current.get(id).visibility,
    setLayoutProperty(id, property, value) {
      assert.equal(property, 'visibility');
      current.get(id).visibility = value;
      changes.push([id, value]);
    },
  }, layers);
  assert.deepEqual(changes, ['land', 'labels', 'roads', 'places'].map(id => [id, 'none']));
  changes.length = 0;
  current.delete('roads');
  current.set('places', { id: 'places', visibility: 'none' });
  restore();
  assert.deepEqual(changes, [['land', 'visible'], ['labels', 'visible']]);
});
