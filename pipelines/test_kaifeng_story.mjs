import assert from 'node:assert/strict'
import test from 'node:test'
import { chapters } from '../src/specials/beneath-kaifeng/story.ts'

test('film order and duration', () => {
  assert.equal(chapters.map(c => c.id).join(' '),
    'street rivers silt dujiangyan canal siege avulsion wuhan breach reservoir return')
  assert.deepEqual(chapters.map(c => c.duration), [25, 25, 23, 23, 25, 35, 25, 32, 35, 33, 19])
})

test('historical anchors and the separate 1947 restoration cue', () => {
  assert.deepEqual(chapters.filter(c => c.year !== null).map(c => [c.id, c.year]), [
    ['street', 1642], ['canal', 1471], ['siege', 1642], ['avulsion', 1855],
    ['wuhan', 1931], ['breach', 1938], ['reservoir', 2003],
  ])
  const index = chapters.findIndex(c => c.id === 'breach')
  const breach = chapters[index]
  assert.equal(breach.date, '9 June 1938 → 1947')
  const offsets = breach.cues.filter(cue => cue.text.includes('1947'))
    .map(cue => cue.offset)
  assert.deepEqual(offsets, [29.5])
  const start = chapters.slice(0, index).reduce((sum, c) => sum + c.duration, 0)
  assert.equal(start + offsets[0], 242.5)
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
    assert.equal(cues[0].offset, 0)
    for (const [i, cue] of cues.entries()) {
      assert.ok(cue.at < (cues[i + 1]?.at ?? 1))
      const seconds = (cues[i + 1]?.offset ?? duration) - cue.offset
      assert.ok(seconds >= 3.5 && cue.text.trim())
      assert.ok(cue.text.length / seconds <= 15, cue.text)
    }
  })
}
