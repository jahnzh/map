// Run with Node 24 and FFmpeg on PATH (or set FFMPEG to its executable).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { chapters } from '../src/specials/beneath-kaifeng/story.ts'

test('narration matches the recorded script and leaves breathing room at every cut', () => {
  const script = chapters.map(({ duration, cues }) => [duration, cues])
  assert.equal(createHash('sha256').update(JSON.stringify(script)).digest('hex'),
    '0fd3d3f3fc71ccc5f985cc652ed86cd5173515c2d6f1e14fb2a68af290df3a30',
    'Script or timing changed. Review the narration before updating the recorded script hash.')

  const rate = 24000
  const file = 'public/beneath-kaifeng/narration-en.mp3'
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),
    'de45fdd3f0fcdad7abb0ee1c036ffb4c27930d933dfebc987625720e4a740514',
    'The recording changed. Check the full mix against the transcript.')
  const result = spawnSync(process.env.FFMPEG || 'ffmpeg', [
    '-v', 'error', '-i', file, '-f', 'f32le', '-',
  ], { maxBuffer: rate * 4 * (1 + chapters.reduce((t, c) => t + c.duration, 0)) })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stderr.toString())
  const audio = new Float32Array(result.stdout.buffer, result.stdout.byteOffset, result.stdout.length / 4)
  let start = 0
  for (const { duration, cues } of chapters) {
    for (const [i, cue] of cues.entries()) {
      const first = Math.round((start + cue.offset) * rate)
      const end = Math.round((start + (cues[i+1]?.offset ?? duration)) * rate)
      const samples = audio.subarray(first, end)
      let onset = -1, last = -1, peak = 0
      for (const [j, sample] of samples.entries()) {
        peak = Math.max(peak, Math.abs(sample))
        if (Math.abs(sample) < 0.004) continue
        if (onset === -1) onset = j
        if (last !== -1) assert.ok(j - last < 2 * rate, cue.text)
        last = j
      }
      assert.ok(peak > 0.1 && peak < 0.97, cue.text)
      assert.ok(onset > rate * 0.08 && onset < rate * 0.9, cue.text)
      const tail = (samples.length - last) / rate
      assert.ok(tail > 0.04 && tail < 2, cue.text)
    }
    start += duration
  }
  assert.equal(audio.length, Math.round(start * rate))
})
