import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sequence, offsetAt, reservoirSwitch } from './timeline.ts';
import { chapters } from './story.ts';
import { stillOverrides as models } from './models/stills.ts';
import { stillOverrides as maps } from './maps/stills.ts';
import { createShot } from './models/index.ts';
import { description, nextStill, stillCaption, stillEvidence, stillFile } from './stills.ts';

test('every cue has a local image, a visual description and reconstruction notes', () => {
  const files = { ...models, ...maps };
  for (const { id, cues } of chapters) {
    assert.equal(files[id].length, cues.length);
    assert.ok(stillEvidence(id).note);
    for (const [i, cue] of cues.entries()) {
      assert.ok(description(id, i), id + ' cue ' + i);
      const name = stillFile(id, i, cue.at);
      assert.equal(name, files[id][i]);
      assert.match(name, /^[a-z0-9-]+\.webp$/);
      const bytes = readFileSync(
        new URL('../../../public/beneath-kaifeng/stills/' + name, import.meta.url),
      );
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    }
  }
});

test('the poster sequence follows the narration and both Landsat observations', () => {
  assert.equal(stillFile('return', 1, 1), stillFile('street', 0, 0));
  assert.notEqual(stillFile('siege', 3, 0.84), stillFile('siege', 0, 0));
  assert.match(stillCaption('siege', 3), /Dichen/);
  assert.match(stillCaption('breach', 3), /1947/);
  assert.match(stillCaption('avulsion', 2), /1900/);
  const { shots, total } = sequence(chapters);
  const reservoir = shots.find(s => s.id === 'reservoir');
  const cut = reservoir.start + offsetAt(reservoir, reservoirSwitch);
  assert.equal(nextStill(cut - 0.01, 'reservoir-1993.webp'), 'reservoir.webp');
  assert.equal(stillFile('reservoir', 1, 0.4096), 'reservoir-1993.webp');
  assert.equal(stillFile('reservoir', 1, 0.41), 'reservoir.webp');
  assert.equal(nextStill(cut, 'reservoir.webp'), 'return.webp');
  assert.equal(nextStill(total, 'street.webp'), undefined);
});

test('still mode carries all model credits without constructing WebGL scenes in the player', () => {
  for (const id of Object.keys(models)) {
    const shot = createShot(id, true);
    try {
      assert.deepEqual(stillEvidence(id).sources, shot.sources);
    } finally {
      shot.dispose();
    }
  }
});
