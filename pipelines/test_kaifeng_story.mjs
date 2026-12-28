import assert from 'node:assert/strict'
import test from 'node:test'
import { chapters } from '../src/specials/beneath-kaifeng/story.ts'

test('film order and duration', () => {
  assert.equal(chapters.map(c => c.id).join(' '),
    'street rivers silt dujiangyan canal siege avulsion wuhan breach reservoir return')
  assert.deepEqual(chapters.map(c => c.duration), [23, 23, 18, 18, 22, 24, 19, 20, 25, 25, 15])
})

for (const chapter of chapters) {
  test(chapter.id, () => {
    const { title, place, date, year, duration, note, sources, cues } = chapter
    assert.ok(title && place && date && note && sources.length)
    assert.ok(year === null || (Number.isInteger(year) && year !== 0))
    for (const source of sources) {
      assert.ok(source.credit && source.title)
      assert.equal(new URL(source.url).protocol, 'https:')
    }
    assert.ok(cues.length >= 2 && cues.length <= 4)
    assert.equal(cues[0].at, 0)
    for (const [i, cue] of cues.entries()) {
      const seconds = ((cues[i + 1]?.at ?? 1) - cue.at) * duration
      assert.ok(seconds >= 3.5 && cue.text.trim())
      assert.ok(cue.text.length / seconds <= 15, cue.text)
    }
  })
}
