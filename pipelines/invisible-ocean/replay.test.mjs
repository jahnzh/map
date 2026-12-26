// Run from the repository root with Node 24: node --test pipelines/invisible-ocean/replay.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { connected, dayOf, frame, leg } from '../../src/views/invisible-ocean/tracks.ts';

const floats = JSON.parse(readFileSync('public/data/invisible-ocean.json', 'utf8'));

test('every fix resolves to its own UTC day and only earlier profiles appear between fixes', () => {
  for (const track of floats) {
    const { fixes } = track;
    assert.equal(frame(track, dayOf(fixes[0]) - 1).prev, undefined);
    assert.equal(frame(track, dayOf(fixes.at(-1)) + 1).xy, undefined);
    for (const [i, fix] of fixes.entries()) {
      const day = dayOf(fix);
      assert.equal(frame(track, day).xy, fix.xy);
      const next = fixes[i + 1];
      if (!next || dayOf(next) <= day + 1) continue;
      const cursor = frame(track, day + 1);
      assert.equal(cursor.prev, fix);
      assert.equal(Boolean(cursor.xy), connected(fix, next));
    }
  }
});

test('missing cycles and long gaps break the trail independently', () => {
  const a = { cycle: 1, date: '2021-02-01' };
  assert.equal(connected(a, { cycle: 3, date: '2021-02-11' }), false);
  assert.equal(connected(a, { cycle: 2, date: '2021-02-17' }), false);
});

test('dateline legs touch both edges, never run across the map', () => {
  assert.deepEqual(leg([179, 0], [-179, 2]), [[[179, 0], [180, 1]], [[-180, 1], [-179, 2]]]);
  assert.deepEqual(leg([-179, 0], [179, 2], 0.75), [[[-179, 0], [-180, 1]], [[180, 1], [179.5, 1.5]]]);
  const track = floats.find(f => f.wmo === '5906176');
  assert.equal(frame(track, 619).prev.cycle, 91);
  assert(Math.abs(frame(track, 619).xy[0]) > 179);
});
