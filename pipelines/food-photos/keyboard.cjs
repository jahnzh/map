// Run against a local Pages preview with playwright-core on NODE_PATH.
// CDP_URL=http://127.0.0.1:9575 PREVIEW_URL=http://127.0.0.1:5875/map/ node pipelines/food-photos/keyboard.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

async function check(page, atlas, name, mode) {
  const url = new URL(process.env.PREVIEW_URL);
  url.searchParams.set('view', atlas + '-atlas');
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.locator('.photo-card').first().waitFor();
  await page.locator('aside input[type=search]').fill(name);
  const card = page.locator('.photo-card button').filter({ hasText: name }).first();
  await card.focus();
  const illustrated = await card.locator('img').count() > 0;
  if (mode !== 'either') assert.equal(illustrated, mode !== 'text', name);
  await page.keyboard.press('Enter');
  const article = page.getByRole('article', { name, exact: true });
  await article.waitFor();
  const focused = locator => locator.evaluate(el => el === document.activeElement);
  if (illustrated && mode !== 'failed') {
    const enlarge = page.locator('.photo-expand');
    await page.waitForFunction(() => document.querySelector('.photo-expand img')?.naturalWidth);
    assert.ok(await focused(enlarge), name);
    await page.keyboard.press('Enter');
    await page.locator('.photo-portrait dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    assert.ok(await focused(enlarge), name);
    await page.keyboard.press('Tab');
    assert.ok(await focused(page.locator('.photo-portrait summary')), name);
  } else {
    await page.locator('.photo-expand').waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.matches('aside article:focus'));
    assert.ok(await focused(article), name);
    await page.keyboard.press('Tab');
    assert.ok(await article.evaluate(el => el.contains(document.activeElement) && el !== document.activeElement), name);
  }
  console.log('Keyboard passed', atlas, name, mode, await page.evaluate(() => document.activeElement.tagName));
}

async function run() {
  const browser = await chromium.connectOverCDP(process.env.CDP_URL);
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    // Adobe bread gains a photo in the next batch. Keep an unillustrated
    // Bread case as well so both focus paths are always exercised.
    await check(page, 'bread', 'Adobe bread', 'either');
    await check(page, 'bread', 'Ahvenanmaan mustaleipä', 'text');
    await check(page, 'fermentation', 'Abbamar', 'text');
    await check(page, 'bread', 'Agege bread', 'photo');
    await check(page, 'fermentation', 'Aakhone', 'photo');
    await page.route('**/*-panel.webp', route => route.abort());
    await check(page, 'fermentation', 'Aakhone', 'failed');
    await context.close();
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
