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

test('contradictory source records keep their tags and never pulse', () => {
  const fixtures = [
    ['way/234494769', 'Fl', '4', 20, '0.2+(4.8)+0.2+(14.8)'],
    ['node/778613562', 'Fl', '2', 20, '1.2+(18.8)'],
    ['node/5890466285', 'Fl', '3+1', 10, '1+(3)+1+(1)+1+(3)'],
    ['way/206724555', 'Oc', '2', 5, '0.5+(1)+0.5+(3)'],
  ];
  for (const [path, character, group, period, sequence] of fixtures) {
    const url = 'https://www.openstreetmap.org/' + path;
    const p = data.features.find(f => f.properties.sourceUrl === url)?.properties;
    assert.deepEqual([p?.character, p?.group, p?.period, p?.sequence], [character, group, period, sequence]);
    const signal = makeSignal(p);
    assert.match(signal.timing, /unresolved/);
    for (let i = 0; i < period * 10; i++) assert.equal(signal.brightness(i / 10), signal.brightness(0));
  }
});

test('reject inconsistent character, eclipse widths and groups without guessing', () => {
  for (const change of [
    { sequence: '5+(5)' }, { sequence: '1+(3)+2+(4)' },
    { character: 'Oc', sequence: '3+(1)+4+(2)' },
    { character: 'Iso', sequence: '4+(6)' }, { character: 'Iso', group: '2' },
    { character: 'LFl', sequence: '1+(9)' }, { character: 'LFl', period: 3 },
    { group: 'invalid', sequence: '1+(9)' }, { group: '1+2', sequence: '1+(1)+1+(7)' },
  ]) assert.match(makeSignal({ ...base, ...change }).timing, /unresolved/);
  for (const [character, sequence] of [['Iso', '5+(5)'], ['Oc', '(2)+8'], ['LFl', '2+(8)']]) {
    assert.equal(makeSignal({ ...base, character, sequence }).timing, 'Recorded sequence');
  }
});
