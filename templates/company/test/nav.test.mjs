// Navigation lands where it should: from a scrolled page, a click on the logo or on a menu link opens the new page at
// the top (scrollY 0), and a #hash link lands on its target clear of the top edge. A browser run on 127.0.0.1 against
// the built site (the test serves dist/ itself).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { ensureBuilt, serveDist } from './pages-helpers.mjs';

let server, browser, ctx, page;
before(async () => {
  ensureBuilt();
  server = await serveDist();
  browser = await chromium.launch({ channel: 'chrome' });
  ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  page = await ctx.newPage();
});
after(async () => {
  await ctx?.close();
  await browser?.close();
  await server?.close();
});

const settle = () => page.waitForTimeout(400);
async function scrolledTo(url) {
  await page.goto(server.origin + url, { waitUntil: 'load' });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
  await settle();
  assert.ok((await page.evaluate(() => scrollY)) > 300, 'the page is scrolled before the click');
  // on a scrolled page the sticky bar stands in the header's place: a visitor closes it to get the menu back
  const close = page.locator('[data-sticky-cta].is-on [data-sticky-cta-close]');
  if (await close.count()) {
    await close.click();
    await settle();
  }
}
const top = async () => (await settle(), page.evaluate(() => scrollY));

test('the logo lands at the top of the home page', async () => {
  await scrolledTo('/services/consulting/');
  await Promise.all([page.waitForURL(`${server.origin}/`), page.click('.sitehead__logo')]);
  assert.equal(await top(), 0);
});

test('a menu link lands at the top of its page', async () => {
  await scrolledTo('/');
  await Promise.all([page.waitForURL(`${server.origin}/about/`), page.click('.sitehead__list a[href="/about/"]')]);
  assert.equal(await top(), 0);
});

test('a drop-down link lands at the top of its page', async () => {
  await scrolledTo('/about/');
  await page.click('.sitehead__group > summary');
  await Promise.all([page.waitForURL(`${server.origin}/services/training/`), page.click('.sitehead__sub a[href="/services/training/"]')]);
  assert.equal(await top(), 0);
});

test('a footer link lands at the top of its page', async () => {
  await scrolledTo('/services/');
  await Promise.all([page.waitForURL(`${server.origin}/contact/`), page.click('.footer__nav a[href="/contact/"]')]);
  assert.equal(await top(), 0);
});

test('a #hash link lands on its target, clear of the top edge', async () => {
  await page.goto(server.origin + '/services/consulting/', { waitUntil: 'load' });
  const id = await page.evaluate(() => [...document.querySelectorAll('.band[aria-labelledby]')].map((s) => s.getAttribute('aria-labelledby')).filter(Boolean).pop());
  assert.ok(id, 'a section with a heading to link to');
  await page.evaluate((hash) => {
    const a = document.createElement('a');
    a.href = `#${hash}`;
    a.id = 'test-hash-link';
    a.textContent = 'jump';
    document.querySelector('main').prepend(a);
  }, id);
  await page.click('#test-hash-link');
  await settle();
  const y = await page.evaluate((hash) => document.getElementById(hash).getBoundingClientRect().top, id);
  assert.ok(y >= 0 && y < 200, `the target starts ${y}px from the top`);
  assert.ok(page.url().endsWith(`#${id}`));
});

test('"Back to top" in the footer returns to the top', async () => {
  await scrolledTo('/about/');
  await page.click('.footer__top-link');
  assert.equal(await top(), 0);
});
