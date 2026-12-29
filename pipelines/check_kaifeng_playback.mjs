// Optional regression on a fresh Playwright page. Works with desktop and touch contexts.
import assert from 'node:assert/strict'
import { chapters } from '../src/specials/beneath-kaifeng/story.ts'
import { sequence } from '../src/specials/beneath-kaifeng/timeline.ts'

export async function checkChapterAudio(page, url, { motion = false, touch = false } = {}) {
  const { shots, total } = sequence(chapters)
  const press = selector => page.locator(selector)[touch ? 'tap' : 'click']()
  await page.emulateMedia({ reducedMotion: motion ? 'no-preference' : 'reduce' })
  const audioRequests = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/narration-en.mp3')) audioRequests.push(request.url())
  })
  await page.addInitScript(() => {
    window.slices = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const [, offset, duration] = args
      window.slices.push({ offset, duration, length: this.buffer.duration })
      return start.apply(this, args)
    }
  })
  await page.goto(url)
  if (motion) {
    await press('nav [aria-label="Pause"]')
    await press('.chapters')
    if (await page.locator('.edition').innerText() === 'Try animated edition') await press('.edition')
    else await press('dialog [aria-label="Close"]')
    await page.waitForSelector('.stage:not([hidden]) canvas:first-child')
  } else await page.waitForSelector('.poster img')
  assert.equal(audioRequests.length, 0)
  for (const [index, shot] of shots.slice(1).entries()) {
    const t = +(shot.start - 0.5).toFixed(2)
    await page.locator('.rail input').evaluate((input, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, t)
    await page.waitForFunction(text => document.querySelector('.subtitle p').textContent === text,
      shots[index].cues.at(-1).text)
    await press(index ? 'nav [aria-label="Play"]' : '.speaker')
    await page.waitForFunction(text => document.querySelector('.subtitle p').textContent === text,
      shot.cues[0].text, { timeout: 15000 })
    await page.waitForTimeout(300)
    await press('nav [aria-label="Pause"]')
    const slices = await page.evaluate(() => window.slices.splice(0))
    assert.equal(slices.length, 1, shot.id)
    assert.ok(Math.abs(slices[0].offset - t) < 0.001)
    assert.equal(slices[0].duration, undefined, 'No scheduled stop at an edit')
    assert.ok(Math.abs(slices[0].length - total) < 0.05)
    assert.equal(new URL(page.url()).searchParams.get('chapter'), shot.id)
  }
  assert.equal(audioRequests.length, 1)
  assert.equal(new URL(audioRequests[0]).searchParams.get('cut'), '5')
}

// Hold the first 1938 picture while the narration passes the cut. The old
// image may remain, but its date and annotations must go away immediately.
export async function checkDelayedPicture(page, url, { motion = false, touch = false } = {}) {
  const shot = sequence(chapters).shots.find(s => s.id === 'breach')
  const press = selector => page.locator(selector)[touch ? 'tap' : 'click']()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(cut => {
    window.starts = window.stops = 0
    for (const method of ['start', 'stop']) {
      const original = AudioBufferSourceNode.prototype[method]
      AudioBufferSourceNode.prototype[method] = function (...args) {
        window[method + 's']++
        return original.apply(this, args)
      }
    }
    const gate = new Promise(resolve => { window.releasePicture = resolve })
    const decode = HTMLImageElement.prototype.decode
    HTMLImageElement.prototype.decode = async function () {
      if (this.src.endsWith('breach-cue1.webp')) await gate
      return decode.call(this)
    }
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.kind === 'draw' && message.time >= cut) {
        window.heldDraw = true
        gate.then(() => send.call(this, message, ...args))
      } else send.call(this, message, ...args)
    }
  }, shot.start)
  await page.goto(url + '&chapter=wuhan')
  await page.waitForSelector('.poster img')
  if (motion) {
    await press('.chapters')
    await press('.edition')
    await page.waitForSelector('.stage:not([hidden]) canvas:first-child')
  }
  await page.locator('.rail input').evaluate((input, time) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, time)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, shot.start - 0.7)
  await page.waitForFunction(() => document.querySelector('.slug').innerText.includes('1931'))
  await press('.speaker')
  await page.waitForFunction(text => document.querySelector('.subtitle p').textContent === text,
    shot.cues[0].text)
  await page.waitForTimeout(1100)
  assert.equal(await page.locator('.slug').isVisible(), false)
  assert.equal(await page.locator('.annotations span').count(), 0)
  if (motion) assert.ok(await page.evaluate(() => window.heldDraw))
  await page.evaluate(() => window.releasePicture())
  await page.waitForSelector('.slug:visible')
  assert.match(await page.locator('.slug').innerText(), /1938/)
  assert.deepEqual(await page.evaluate(() => [window.starts, window.stops]), [1, 0])
  await press('nav [aria-label="Pause"]')
}
