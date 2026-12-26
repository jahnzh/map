// node --test src/views/a-thousand-lighthouses/signal.test.mjs (Node 24)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeSignal, colours, characters } from './signal.ts';

const data = JSON.parse(readFileSync(new URL('../../../public/data/a-thousand-lighthouses.geojson', import.meta.url)));
const base = { character: 'Fl', period: 10, sourceUrl: 'https://www.openstreetmap.org/way/405049972' };
function flashes(station) {
  const { brightness } = makeSignal(station);
  let n = 0;
  for (let i = 0; i < 1000; i++) {
    if (brightness(i / 100) < 0.5 && brightness((i + 1) / 100) >= 0.5) n++;
  }
  return n;
}

test('one period spans all flashes including compound groups', () => {
  assert.equal(flashes({ ...base, sequence: '1+(9)' }), 1);
  assert.equal(flashes({ ...base, sequence: '(1)+1+(7)+1' }), 2);
  assert.equal(flashes({ ...base, group: '2+1' }), 3);
  assert.equal(flashes({ ...base, character: 'Oc', group: '2' }), 2);
  assert.equal(flashes({ ...base, character: 'Iso' }), 1);
});

test('steady for fixed or unresolved signals, independent phases otherwise', () => {
  for (const change of [{ character: 'F' }, { period: undefined }, { sequence: '2+(9)' }, { group: 'X' }]) {
    assert.equal(flashes({ ...base, ...change }), 0);
  }
  const a = makeSignal(base);
  const b = makeSignal({ ...base, sourceUrl: base.sourceUrl + '1' });
  assert.ok(Array.from({ length: 100 }, (_, i) => a.brightness(i / 10) !== b.brightness(i / 10)).some(Boolean));
});

test('snapshot has distinct sourced stations and bounded cyclic light levels', () => {
  const ids = new Set();
  assert.ok(data.features.length >= 1000);
  for (const { properties: p, geometry: { coordinates: [x, y] } } of data.features) {
    assert.ok(Math.abs(x) <= 180 && Math.abs(y) <= 85);
    assert.ok(colours[p.colour] && characters[p.character]);
    assert.match(p.sourceUrl, /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/);
    assert.ok(!ids.has(p.sourceUrl));
    ids.add(p.sourceUrl);
    const signal = makeSignal(p);
    for (let i = 0; i < 20; i++) {
      const t = i / 3;
      const value = signal.brightness(t);
      assert.ok(value >= 0 && value <= 1);
      assert.ok(Math.abs(signal.brightness(t + (p.period ?? 1)) - value) < 1e-8);
    }
  }
});
