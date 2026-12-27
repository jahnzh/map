// node --test src/lib/view-navigation.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewSwitchUrl } from './view-navigation.ts';

test('normal switches through Lighthouses never resurrect the entry food', () => {
  const entry = new URL('https://example.org/map/?view=fermentation-atlas&food=injera&lang=no&lang=en#atlas');
  const away = viewSwitchUrl(entry.href, 'a-thousand-lighthouses');
  assert.equal(away.href, 'https://example.org/map/?view=a-thousand-lighthouses&lang=no&lang=en#atlas');
  const back = viewSwitchUrl(away.href, 'fermentation-atlas');
  assert.equal(back.href, 'https://example.org/map/?view=fermentation-atlas&lang=no&lang=en#atlas');
  assert.equal(entry.searchParams.get('food'), 'injera');
});

test('atlas-to-atlas and same-view picker resets discard all food parameters', () => {
  for (const target of ['microbial-world-of-food', 'bread-atlas']) {
    const url = viewSwitchUrl('https://example.org/?food=injera&view=bread-atlas&food=stale', target);
    assert.equal(url.search, '?view=' + target);
  }
});
