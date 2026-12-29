// Run with Node 24 and FFmpeg on PATH (or set FFMPEG to its executable).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { chapters } from '../src/specials/beneath-kaifeng/story.ts'

test('narration matches the recorded script and leaves breathing room at every cut', () => {
  const script = chapters.map(({ duration, cues }) => [duration, cues])
  assert.equal(createHash('sha256').update(JSON.stringify(script)).digest('hex'),
    '0ea3dda415689254a44cacb57f1ac291a2ae25c39f548438d55eadd107d4398e',
    'Script or timing changed. Review the narration before updating the recorded script hash.')

  const rate = 24000
  const result = spawnSync(process.env.FFMPEG || 'ffmpeg', [
    '-v', 'error', '-i', 'public/beneath-kaifeng/narration-en.mp3', '-f', 'f32le', '-',
  ], { maxBuffer: 24 * 1024 * 1024 })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stderr.toString())
  const audio = new Float32Array(result.stdout.buffer, result.stdout.byteOffset, result.stdout.length / 4)
  let start = 0
  for (const { duration, cues } of chapters) {
    for (const [i, cue] of cues.entries()) {
      const first = Math.round((start + duration * cue.at) * rate)
      const end = Math.round((start + duration * (cues[i+1]?.at ?? 1)) * rate)
      const samples = audio.subarray(first, end)
      let onset = -1, last = -1, peak = 0
      for (const [j, sample] of samples.entries()) {
        peak = Math.max(peak, Math.abs(sample))
        if (Math.abs(sample) < 0.004) continue
        if (onset === -1) onset = j
        if (last !== -1) assert.ok(j - last < rate, cue.text)
        last = j
      }
      assert.ok(peak > 0.1 && peak < 0.97, cue.text)
      assert.ok(onset > rate * 0.1 && onset < rate * 0.6, cue.text)
      const tail = (samples.length - last) / rate
      assert.ok(tail > 0.1 && tail < 3, cue.text)
    }
    start += duration
  }
  assert.equal(audio.length, start * rate)
})
