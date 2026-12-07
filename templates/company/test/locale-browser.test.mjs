// The region banner in a real browser (headless Chrome): it suggests the visitor's own copy from their browser
// languages, never redirects, stays away once dismissed or once a copy is chosen, and respects reduced motion.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { buildFixture } from './seo-support/fixture.mjs';
import { needBritish } from './copies.mjs';
import { serve } from './seo-support/serve.mjs';

const POST = '/fixture/spelling-demo/';
let site;
let server;
let browser;

before(async () => {
  if (needBritish) return; // every test below is skipped: nothing to build or open
  site = buildFixture();
  server = await serve(site.dist);
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  await server?.close();
  site?.cleanup();
});

/** Opens `path` as a visitor whose browser speaks `locale`; resolves to the page and a closer. */
async function visit(path, locale, options = {}) {
  const context = await browser.newContext({ locale, ...options });
  const page = await context.newPage();
  await page.goto(`${server.url}${path}`);
  await page.waitForLoadState('load');
  return { page, context, banner: page.locator('[data-region-banner]') };
}
const shown = (banner) => banner.isVisible();

test('a British browser on the American page is offered the British copy, and nothing moves it there', { skip: needBritish }, async () => {
  const { page, context, banner } = await visit(POST, 'en-GB');
  try {
    assert.equal(await shown(banner), true);
    const go = banner.locator('[data-region-offer]:visible a');
    assert.equal(await go.getAttribute('href'), '/en-gb/fixture/spelling-demo/');
    assert.match((await banner.textContent()) ?? '', /United Kingdom/);
    await page.waitForTimeout(500);
    assert.equal(new URL(page.url()).pathname, POST, 'the visitor is still on the page they asked for');
  } finally {
    await context.close();
  }
});

test('the banner stays hidden for a visitor who is already on their own copy, or whose language is not on the site', { skip: needBritish }, async () => {
  for (const [path, locale] of [[POST, 'en-US'], [`/en-gb${POST}`, 'en-GB'], [POST, 'de-DE'], [POST, 'en']]) {
    const { context, banner } = await visit(path, locale);
    try {
      assert.equal(await shown(banner), false, `${locale} on ${path}`);
    } finally {
      await context.close();
    }
  }
});

test('an American browser on the British page is offered the American copy', { skip: needBritish }, async () => {
  const { context, banner } = await visit(`/en-gb${POST}`, 'en-US');
  try {
    assert.equal(await shown(banner), true);
    assert.equal(await banner.locator('[data-region-offer]:visible a').getAttribute('href'), POST);
  } finally {
    await context.close();
  }
});

test('dismissing is remembered: the banner does not come back on a reload or another page', { skip: needBritish }, async () => {
  const { page, context, banner } = await visit(POST, 'en-GB');
  try {
    assert.equal(await shown(banner), true);
    await banner.locator('[data-region-dismiss]').click();
    assert.equal(await shown(banner), false);
    await page.reload();
    assert.equal(await shown(page.locator('[data-region-banner]')), false);
    await page.goto(`${server.url}/fixture/`);
    assert.equal(await shown(page.locator('[data-region-banner]')), false);
  } finally {
    await context.close();
  }
});

test('choosing a copy in the footer picker counts as an answer', { skip: needBritish }, async () => {
  const { page, context, banner } = await visit(POST, 'en-GB');
  try {
    assert.equal(await shown(banner), true);
    await page.locator('.region-select summary').click();
    await page.locator('.region-select a[hreflang="en-US"]').click();
    await page.waitForLoadState('load');
    assert.equal(new URL(page.url()).pathname, POST);
    assert.equal(await shown(page.locator('[data-region-banner]')), false, 'the visitor chose the American copy; it does not argue');
  } finally {
    await context.close();
  }
});

test('a copy chosen in the picker keeps the visitor\'s query and #hash', { skip: needBritish }, async () => {
  const { page, context } = await visit(`${POST}?ref=a#color`, 'en-US');
  try {
    await page.locator('.region-select summary').click();
    await page.locator('.region-select a[hreflang="en-GB"]').click();
    await page.waitForURL(/\/en-gb\//);
    const url = new URL(page.url());
    assert.equal(url.pathname, `/en-gb${POST}`);
    assert.equal(url.search, '?ref=a');
    assert.equal(url.hash, '#color');
  } finally {
    await context.close();
  }
});

test('with reduced motion the banner has no animation; without it, it eases in', { skip: needBritish }, async () => {
  const animation = async (reducedMotion) => {
    const { context, banner } = await visit(POST, 'en-GB', { reducedMotion });
    try {
      assert.equal(await shown(banner), true);
      return await banner.evaluate((el) => getComputedStyle(el).animationName);
    } finally {
      await context.close();
    }
  };
  assert.equal(await animation('reduce'), 'none');
  assert.notEqual(await animation('no-preference'), 'none');
});

test('the banner sits over the page and moves nothing when it appears', { skip: needBritish }, async () => {
  const { page, context, banner } = await visit(POST, 'en-GB');
  try {
    assert.equal(await banner.evaluate((el) => getComputedStyle(el).position), 'fixed');
    const before = await page.evaluate(() => document.documentElement.scrollHeight);
    await banner.locator('[data-region-dismiss]').click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), before);
  } finally {
    await context.close();
  }
});
