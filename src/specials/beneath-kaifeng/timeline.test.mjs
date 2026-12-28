import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, sequence, tick, yearAt, yearText } from './timeline.ts';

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
