// With a running preview and Chromium CDP endpoint, run:
// node src/views/drowned-world/interactions.browser.mjs <CDP URL> <site base URL>
// Resolve playwright-core locally or set PLAYWRIGHT_CORE to its index.mjs path.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser = await chromium.connectOverCDP(process.argv[2]);
const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
try {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('?view=drowned-world', process.argv[3]).href);
  await page.locator('.dw-bar').waitFor();
  const zoom = page.locator('.maplibregl-ctrl-zoom-in');
  const bounds = await zoom.boundingBox();
  const map = await page.locator('.globe-canvas').boundingBox();
  assert.ok(bounds.y >= map.y && bounds.y + bounds.height <= map.y + map.height);
  await zoom.tap();

  for (const [action, expected] of [
    ['coast', '−5,000 m'], ['reset', '0 m'], ['replace', '+1,000 m'],
    ['slider', '−120 m'], ['increment', '+1 m'], ['bookmark', '−4,000 m'],
  ]) {
    // Trigger the second action before even a slow renderer can finish Abyss.
    await page.evaluate(async action => {
      const presets = document.querySelectorAll('.dw-presets button');
      const input = document.querySelector('#dw-level');
      const change = value => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      change(0);
      await Promise.resolve();
      presets[0].click();
      if (action === 'coast') document.querySelector('.drowned-panel input[type=checkbox]').click();
      if (action === 'reset') presets[2].click();
      if (action === 'replace') presets[3].click();
      if (action === 'slider') change(-120);
      if (action === 'increment') document.querySelector('.dw-row button:last-child').click();
      if (action === 'bookmark') document.querySelector('.bookmark-btn:last-child .bm-label').click();
    }, action);
    await page.waitForTimeout(850);
    const value = await page.locator('#dw-level').getAttribute('aria-valuetext');
    console.log(action, value);
    assert.equal(value, expected);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Read before the next frame so the check cannot pass on a delayed animation.
  const reset = await page.evaluate(async () => {
    document.querySelectorAll('.dw-presets button')[2].click();
    await Promise.resolve();
    return document.querySelector('#dw-level').getAttribute('aria-valuetext');
  });
  assert.equal(reset, '0 m');
  console.log('reduced motion reset before next frame', reset);
  assert.deepEqual(errors, []);
} finally {
  await context.close();
  await browser.close();
}
