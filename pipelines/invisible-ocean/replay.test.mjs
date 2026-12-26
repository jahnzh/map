// Run from the repository root with Node 24: node --test pipelines/invisible-ocean/replay.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { startPlayback } from '../../src/views/invisible-ocean/playback.ts';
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

// Drive timers and paints separately. A busy renderer can service many timers
// before the next frame or the MediaQueryList change notification.
function replay(day = 517) {
  const motion = Object.assign(new EventTarget(), { matches: false });
  const updates = [];
  const frames = new Map();
  let interval, period, id = 0;
  const clock = {
    document: { hidden: false },
    setInterval(callback, ms) {
      assert.equal(interval, undefined);
      interval = callback;
      period = ms;
      return ++id;
    },
    clearInterval() { interval = undefined; },
    requestAnimationFrame(callback) { frames.set(++id, callback); return id; },
    cancelAnimationFrame(handle) { frames.delete(handle); },
  };
  return {
    motion, updates, frames,
    play: () => startPlayback(motion, () => day, values => {
      day = values.day ?? day;
      updates.push(values);
    }, clock),
    tick(ms) {
      if (interval) {
        assert.equal(period, ms);
        interval();
      }
    },
    paint() {
      for (const [key, callback] of frames) {
        frames.delete(key);
        callback();
      }
    },
    running: () => !!interval,
  };
}

test('reduced motion takes effect on the first mismatched tick even with a delayed event', () => {
  const r = replay();
  r.play();
  r.tick(140); // the previous step is still waiting for a frame
  r.motion.matches = true;
  r.tick(140);
  assert.equal(r.running(), false);
  assert.equal(r.frames.size, 0);
  for (let i = 0; i < 6; i++) r.tick(140);
  r.paint();
  r.motion.dispatchEvent(new Event('change'));
  assert.deepEqual(r.updates, [{ playing: false }]); // no 517 → 587 jump
});

test('a preference change between the timer and paint cancels the pending step', () => {
  const r = replay();
  r.play();
  r.tick(140);
  r.motion.matches = true;
  r.paint();
  assert.deepEqual(r.updates, [{ playing: false }]);
  assert.equal(r.running(), false);
});

test('late frames coalesce, manual pause cancels a frame and resume continues from the last day', () => {
  const r = replay();
  const stop = r.play();
  for (let i = 0; i < 15; i++) r.tick(140);
  assert.equal(r.frames.size, 1);
  assert.equal(r.updates.length, 0);
  r.paint();
  r.tick(140);
  stop();
  r.paint();
  assert.deepEqual(r.updates, [{ day: 519, playing: true }]);
  r.play();
  r.tick(140);
  r.paint();
  assert.deepEqual(r.updates.at(-1), { day: 521, playing: true });
});

test('change event stops immediately, explicit reduced play uses 10-day steps and stops at the end', () => {
  const r = replay(718);
  r.play();
  r.motion.matches = true;
  r.motion.dispatchEvent(new Event('change'));
  assert.equal(r.running(), false);
  r.play();
  r.tick(1000);
  r.paint();
  r.tick(1000);
  r.paint();
  assert.deepEqual(r.updates, [
    { playing: false }, { day: 728, playing: true }, { day: 729, playing: false },
  ]);
  assert.equal(r.running(), false);
});

test('a delayed event from the previous session does not cancel explicit reduced play', () => {
  const r = replay();
  r.play();
  r.motion.matches = true;
  r.tick(140);
  r.play();
  r.motion.dispatchEvent(new Event('change'));
  r.tick(1000);
  r.paint();
  assert.deepEqual(r.updates, [{ playing: false }, { day: 527, playing: true }]);
});
