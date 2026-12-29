import assert from 'node:assert/strict';
import test from 'node:test';
import { dissolve, framing } from './edits.ts';
import { chapters } from './story.ts';
import { sequence } from './timeline.ts';

test('only the two Kaifeng scale changes mix scenes, with pins clear throughout', () => {
  const { shots } = sequence(chapters);
  const mixes = [];
  for (const [i, shot] of shots.entries()) {
    const { id, duration } = shot;
    const span = dissolve(id);
    if (span) mixes.push([id, shots[i + 1].id]);
    const end = (left) => framing(id, duration - left, left, 1);
    assert.equal(end(2).labels, 1);
    if (id === 'canal') assert.equal(end(1).labels, 0);
    assert.equal(end(span).incoming, 0);
    assert.equal(end(span).labels, 0);
    assert.equal(end(0).incoming, span ? 1 : 0);
    if (span) {
      assert.equal(end(span / 2).incoming, 0.5);
      assert.equal(end(span / 2).labels, 0);
    }
  }
  assert.deepEqual(mixes, [['street', 'rivers'], ['rivers', 'silt']]);
});

test('framing survives retiming and reverse seeks in both orientations', () => {
  for (const { id, duration } of chapters) {
    for (const aspect of [390 / 844, 16 / 9]) {
      const samples = [0, 0.1, 0.35, 1.2, 2.7, 4.5];
      const entrance = samples.map((s) => framing(id, s, duration - s, aspect));
      for (const s of samples) {
        const frame = framing(id, duration - s, s, aspect);
        assert.deepEqual(frame, framing(id, duration + 3 - s, s, aspect));
        assert.ok(Object.values(frame).every(Number.isFinite));
      }
      assert.deepEqual(entrance, samples.map((s) => framing(id, s, duration + 3 - s, aspect)));
    }
  }
});

test('opening and return leave the same street and excavation camera untouched', () => {
  for (const aspect of [0.46, 1.65]) {
    for (const id of ['street', 'return']) {
      for (const [a, b] of [[0, 15], [15, 0]]) {
        const { zoom, lift, forward, right, tilt } = framing(id, a, b, aspect);
        assert.deepEqual([zoom, lift, forward, right, tilt], [1, 0, 0, 0, 0]);
      }
    }
  }
});

test('the eye follows the intake and paper before the cuts and the field opens out', () => {
  for (const aspect of [390 / 844, 16 / 9]) {
    const end = (id, left) => framing(id, 15 - left, left, aspect);
    assert.ok(end('dujiangyan', 0).right > end('dujiangyan', 2).right);
    assert.ok(end('wuhan', 0).forward > end('wuhan', 1).forward);
    assert.ok(end('wuhan', 0).tilt < end('wuhan', 1).tilt);
    assert.ok(framing('breach', 0, 20, aspect).zoom > framing('breach', 3, 17, aspect).zoom);
    assert.equal(end('breach', 0).zoom, 1);
  }
});
