// Optional browser regression. Pass a fresh Playwright page and the film URL.
// The page needs no graphics acceleration. The check observes the real Web
// Audio calls while seeking and playing over all ten chapter boundaries.
import assert from 'node:assert/strict'
import { chapters } from '../src/specials/beneath-kaifeng/story.ts'
import { sequence } from '../src/specials/beneath-kaifeng/timeline.ts'

export async function checkChapterAudio(page, url) {
  const { shots, total } = sequence(chapters)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const audioRequests = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/narration-en.mp3')) audioRequests.push(request.url())
  })
  await page.addInitScript(() => {
    window.slices = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const [, offset, duration] = args
      window.slices.push({
        offset, duration, length: this.buffer.duration,
        caption: document.querySelector('.subtitle p').textContent,
      })
      return start.apply(this, args)
    }
  })
  await page.goto(url)
  await page.waitForSelector('.poster img')
  assert.equal(audioRequests.length, 0)
  for (const [index, shot] of shots.slice(1).entries()) {
    const t = shot.start - 0.5
    await page.locator('.rail input').evaluate((input, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, t)
    await page.waitForFunction(text => document.querySelector('.subtitle p').textContent === text,
      shots[index].cues.at(-1).text)
    await page.locator(index ? 'nav [aria-label="Play"]' : '.speaker').click()
    await page.waitForFunction(cut => window.slices.some(s => s.offset === cut), shot.start,
      { timeout: 15000 })
    await page.locator('nav [aria-label="Pause"]').click()
    const slices = await page.evaluate(() => window.slices.splice(0))
    assert.equal(slices[0].offset, t)
    assert.equal(slices[0].duration, 0.5, 'The source must stop even if rendering stalls')
    const incoming = slices.find(s => s.offset === shot.start)
    assert.equal(incoming.caption, shot.cues[0].text, shot.id)
    assert.equal(incoming.duration, shot.duration)
    assert.equal(incoming.length, total)
  }
  assert.equal(audioRequests.length, 1)
}
