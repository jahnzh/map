import test from 'node:test';
import assert from 'node:assert/strict';
import {
  archiveBins,
  chapterDates,
  clock,
  offsetAt,
  reservoirSwitch,
  reservoirObservation,
  sequence,
  tick,
  yearAt,
  yearText,
} from './timeline.ts';

test('random access starts chapters on their exact boundaries and clamps the ending', () => {
  const film = sequence([{ duration: 23 }, { duration: 18 }, { duration: 22 }]);
  assert.equal(film.total, 63);
  for (const [time, index, p] of [
    [63, 2, 1],
    [23, 1, 0],
    [32, 1, 0.5],
    [41, 2, 0],
    [0, 0, 0],
    [-1, 0, 0],
    [80, 2, 1],
  ]) {
    assert.equal(film.at(time).index, index);
    assert.equal(film.at(time).p, p);
  }
  assert.equal(clock(63.8), '1:03');
});

test('one step crosses the era boundary, never producing a year zero', () => {
  assert.equal(yearAt(tick(-1) + 1), 1);
  assert.equal(yearAt(tick(1) - 1), -1);
  assert.equal(yearText(-602), '602 BCE');
  for (let i = -602; i < 2030; i++) {
    assert.notEqual(yearAt(i), 0);
    assert.equal(tick(yearAt(i)), i);
  }
});

import { chapters } from './story.ts';
import archive from '../../../public/data/beneath-kaifeng/floods.json' with { type: 'json' };

test('the histogram counts released years once and stops at the end of the file', () => {
  const bins = archiveBins(archive.years);
  assert.equal(bins.length, 104);
  assert.deepEqual(bins[24], { start: -2, end: 23, count: 2 });
  assert.deepEqual(bins.at(-1), { start: 1974, end: 1982, count: 1 });
  assert.equal(
    bins.reduce((n, b) => n + b.count, 0),
    563,
  );
  for (const bin of bins)
    assert.equal(bin.count, archive.years.filter((y) => y >= bin.start && y <= bin.end).length);
});

test('film dates and table differences do not change the released years', () => {
  const film = sequence(chapters);
  assert.equal(clock(film.total), '5:00');
  const anchors = chapterDates(film.shots);
  assert.deepEqual(
    anchors.map((a) => a.year),
    [1642, 1471, 1642, 1855, 1931, 1938, 1947, 2003],
  );
  const { i, offset } = anchors.find((a) => a.year === 1947);
  const restored = film.at(film.shots[i].start + offset);
  assert.equal(offset, 30.74);
  assert.equal(film.shots[i].start + offset, 239.74);
  assert.equal(restored.shot.id, 'breach');
  assert.equal(restored.p, 0.85);
  for (const year of [1642, 1931, 1951]) assert.ok(archive.years.includes(year));
  for (const year of [1938, 1947, 2003]) assert.ok(!archive.years.includes(year));
});

test('reservoir still and caption cross the same boundary in both directions', () => {
  const film = sequence(chapters);
  const reservoir = film.shots.find((s) => s.id === 'reservoir');
  const cut = offsetAt(reservoir, reservoirSwitch);
  for (const seconds of [0, cut - 0.01, cut, reservoir.duration - 0.01, cut, cut - 0.01]) {
    const { p } = film.at(reservoir.start + seconds);
    assert.deepEqual(
      reservoirObservation(p),
      seconds < cut
        ? { image: 'reservoir-1993', date: '24 Sep 1993' }
        : { image: 'reservoir', date: '15 Sep 2013' },
    );
  }
});

test('every transcript jump reaches the exact scene cue, including Dichen and both Min branches', () => {
  const film = sequence(chapters);
  for (const shot of film.shots) {
    for (const cue of shot.cues) {
      const t = shot.start + cue.offset;
      assert.equal(film.at(t).p, cue.at);
      if (cue.at) assert.ok(film.at(t - 0.01).p < cue.at);
    }
  }
});

test('audio and animation positions round-trip between cue anchors after arbitrary seeks', () => {
  const film = sequence(chapters);
  for (const shot of film.shots) {
    for (const p of [0.9, 0.3, 0.81, 0.02, 0.5, 0.99, 0]) {
      const t = shot.start + offsetAt(shot, p);
      assert.equal(film.at(t).p, p);
    }
  }
});
