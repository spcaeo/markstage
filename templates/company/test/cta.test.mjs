// Calls to action: every `data-cta` opens the one booking dialog, the
// booking calendar's address appears only inside it, the sticky bar shows and hides as it should, and the exit popup
// opens once a day on desktop pointers, never on the contact or thank-you page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { REGIONAL } from './copies.mjs';
import { ORIGIN, root, scrollTo, settings, settle, startSite } from './cta-server.mjs';

const site = settings();
let GUIDE; // set once the server is up (its port is free, so it is not known earlier)
let stop;
let browser;
before(async () => {
  stop = await startSite();
  GUIDE = `${ORIGIN}/styleguide/cta/`;
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  await stop?.();
});

/** A page in its own context; `options` are Playwright context options. Errors in the page fail the test. */
async function open(url = GUIDE, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await settle(page);
  return { context, page, errors };
}
const isOn = (page) => page.evaluate(() => document.querySelector('[data-sticky-cta]').classList.contains('is-on'));
const dialogOpen = (page, sel = '[data-cta-dialog]') => page.evaluate((s) => document.querySelector(s)?.open === true, sel);
const mouseOutTop = (page) => page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseout', { clientY: -1, relatedTarget: null, bubbles: true })));
const scrollFraction = async (page, f) => {
  await page.evaluate((k) => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * k), f);
  await settle(page);
};

test('a click on any data-cta opens the booking dialog, and Escape closes it', async () => {
  const { context, page, errors } = await open();
  const targets = await page.locator('[data-cta]:not([data-cta-dialog] *)').evaluateAll((els) => els.map((el, i) => (el.setAttribute('data-test-cta', String(i)), el.getAttribute('data-cta-source') ?? '')));
  assert.ok(targets.length >= 5, `the style guide has several calls to action (${targets})`);
  let opened = 0;
  for (let i = 0; i < targets.length; i++) {
    const el = page.locator(`[data-test-cta="${i}"]`);
    // the sticky bar's and the exit popup's buttons are tested with their own parts below
    if (await el.evaluate((n) => !!n.closest('[data-exit], [data-sticky-cta]'))) continue;
    await el.scrollIntoViewIfNeeded();
    await settle(page);
    const before = page.url();
    await el.click();
    assert.equal(await dialogOpen(page), true, `"${targets[i]}" opens the dialog`);
    assert.equal(page.url(), before, 'no navigation');
    await page.keyboard.press('Escape');
    assert.equal(await dialogOpen(page), false, 'Escape closes it');
    opened++;
  }
  assert.ok(opened >= 3, `${opened} calls to action opened the dialog`);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a Ctrl, Cmd, Shift or middle click keeps its normal behaviour', async () => {
  const { context, page } = await open();
  const result = await page.evaluate(() => {
    const link = document.querySelector('.faq-ask__btn');
    const out = {};
    for (const [name, init] of Object.entries({ ctrl: { ctrlKey: true }, meta: { metaKey: true }, shift: { shiftKey: true }, middle: { button: 1 } })) {
      const e = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
      link.dispatchEvent(e);
      out[name] = e.defaultPrevented;
    }
    out.open = document.querySelector('[data-cta-dialog]').open;
    return out;
  });
  assert.deepEqual(result, { ctrl: false, meta: false, shift: false, middle: false, open: false });
  await context.close();
});

test('"Pick a time" goes to the booking calendar in a new tab; "Send a message instead" goes to the contact page', async () => {
  const { context, page } = await open();
  await page.locator('.faq-ask__btn').scrollIntoViewIfNeeded();
  await page.locator('.faq-ask__btn').click();
  const book = page.locator('[data-cta-book]');
  assert.equal(await book.getAttribute('href'), site.booking.url);
  assert.equal(await book.getAttribute('target'), '_blank');
  assert.match((await book.getAttribute('rel')) ?? '', /noopener/);
  const message = page.locator('[data-cta-message]');
  // the page names a service, so the message link carries it
  assert.equal(await message.getAttribute('href'), `${site.booking.contactPath}?service=${site.services[0].id}`);
  // a button that names its own service wins for that opening
  await page.keyboard.press('Escape');
  await page.evaluate((id) => document.querySelector('.faq-ask__btn').setAttribute('data-cta-service', id), site.services[2].id);
  await page.locator('.faq-ask__btn').click();
  assert.equal(await message.getAttribute('href'), `${site.booking.contactPath}?service=${site.services[2].id}`);
  await context.close();
});

test('the dialog says who the call is with, what you get and what to expect', async () => {
  const { context, page } = await open();
  await page.locator('.faq-ask__btn').scrollIntoViewIfNeeded();
  await page.locator('.faq-ask__btn').click();
  const dlg = page.locator('[data-cta-dialog]');
  const text = (await dlg.textContent()).replace(/\s+/g, ' ');
  assert.ok(text.includes(site.cta.sticky.text), 'the page\'s sticky text is the title');
  assert.ok(text.includes('Alex Rivera'), 'the host\'s name');
  assert.ok(text.includes('Founder, Example Co'), 'the host\'s role');
  for (const line of [...site.callPoints, ...site.trust]) assert.ok(text.includes(line), `"${line}"`);
  assert.ok(text.includes(`${site.booking.minutes}-minute`), 'the length of the call');
  // a click outside the panel closes it; the close button too
  await page.mouse.click(5, 5);
  assert.equal(await dialogOpen(page), false, 'a click outside closes it');
  await page.locator('.faq-ask__btn').click();
  await dlg.getByRole('button', { name: 'Close' }).click();
  assert.equal(await dialogOpen(page), false, 'the close button closes it');
  await context.close();
});

test('the booking calendar is linked from the dialog only, on every built page', () => {
  const pages = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) pages.push(p);
    }
  })(path.join(root, 'dist'));
  assert.ok(pages.length > 5);
  for (const file of pages) {
    const html = fs.readFileSync(file, 'utf8');
    const outside = html.replace(/<dialog class="ctad"[\s\S]*?<\/dialog>/, '');
    assert.ok(!outside.includes(site.booking.url), `${path.relative(root, file)} links the calendar outside the dialog`);
  }
});

test('the call to action last clicked is remembered for the contact form', async () => {
  const { context, page } = await open();
  await page.locator('.faq-ask__btn').scrollIntoViewIfNeeded();
  await page.locator('.faq-ask__btn').click();
  assert.equal(await page.evaluate(() => sessionStorage.getItem('site-cta-source')), 'faq-ask');
  await context.close();
});

test('the sticky bar shows once the title has gone, gives way to a closing call to action and a dialog, and stays away once closed', async () => {
  const { context, page, errors } = await open();
  assert.equal(await isOn(page), false, 'not while the title is on screen');
  const shiftBefore = await page.evaluate(() => document.documentElement.scrollHeight);
  await scrollTo(page, '#fill-1', -150);
  assert.equal(await isOn(page), true, 'once the title has scrolled away');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-sticky-cta]')).position), 'fixed');
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), shiftBefore, 'the bar takes no room in the page');
  assert.ok(Number(await page.evaluate(() => document.querySelector('[data-sticky-cta]').style.getPropertyValue('--scta-p'))) > 0, 'the reading progress line has a length');
  const bar = page.locator('[data-sticky-cta]');
  assert.equal(await bar.locator('[data-cta]').count(), 1, 'its button opens the dialog');
  assert.ok((await bar.innerText()).includes(site.cta.sticky.text));
  for (const line of site.trust) assert.ok((await bar.locator('.scta__trust').textContent()).includes(line));

  await scrollTo(page, '#closing', 100);
  assert.equal(await isOn(page), false, 'hidden while the closing card is on screen');
  await scrollTo(page, '#offer', 100);
  assert.equal(await isOn(page), false, 'hidden while the offer box is on screen');
  await scrollTo(page, '#faq', 100);
  assert.equal(await isOn(page), false, 'hidden while the FAQ strip is on screen');
  await scrollTo(page, '#form', 100);
  assert.equal(await isOn(page), false, 'hidden while the contact form is on screen');
  await scrollTo(page, '#fill-2', -150);
  assert.equal(await isOn(page), true, 'back between them');

  await bar.locator('[data-cta]').click();
  assert.equal(await dialogOpen(page), true);
  assert.equal(await isOn(page), false, 'hidden while a dialog is open');
  await page.keyboard.press('Escape');
  await settle(page);
  assert.equal(await isOn(page), true, 'back when the dialog closes');

  await bar.getByRole('button', { name: 'Close this bar' }).click();
  assert.equal(await isOn(page), false, 'closed');
  await scrollTo(page, '#fill-3', -150);
  assert.equal(await isOn(page), false, 'stays away for the visit');
  await page.reload();
  await scrollTo(page, '#fill-1', -150);
  assert.equal(await isOn(page), false, 'and after a reload');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the sticky bar never shows on the contact page or the thank-you page', async () => {
  const html = await (await fetch(GUIDE)).text();
  const routes = [site.booking.contactPath, '/thank-you/', ...REGIONAL.flatMap((l) => [`${l.prefix}${site.booking.contactPath}`, `${l.prefix}/thank-you/`])];
  for (const route of routes) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.route(`${ORIGIN}${route}`, (r) => r.fulfill({ contentType: 'text/html', body: html }));
    await page.goto(`${ORIGIN}${route}`);
    await scrollTo(page, '#fill-1', -150);
    assert.equal(await isOn(page), false, route);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('has-sticky-cta')), false, route);
    await context.close();
  }
});

test('the exit popup opens once, after 20% of the page, when the pointer leaves through the top', async () => {
  const { context, page, errors } = await open();
  await scrollFraction(page, 0.1);
  await mouseOutTop(page);
  assert.equal(await dialogOpen(page, '[data-exit]'), false, 'not before 20% of the page');
  await scrollFraction(page, 0.25);
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseout', { clientY: 300, relatedTarget: null, bubbles: true })));
  assert.equal(await dialogOpen(page, '[data-exit]'), false, 'not when the pointer leaves by the side or bottom');
  await mouseOutTop(page);
  assert.equal(await dialogOpen(page, '[data-exit]'), true, 'opens');
  const text = (await page.locator('[data-exit]').textContent()).replace(/\s+/g, ' ');
  for (const word of [site.cta.exit.kicker, site.cta.exit.heading, site.cta.exit.lead, site.cta.exit.note]) assert.ok(text.includes(word), word);
  assert.equal(await isOn(page), false, 'the sticky bar is out of the way');

  // its button opens the booking dialog in its place
  await page.locator('[data-exit] [data-cta]').click();
  assert.equal(await dialogOpen(page, '[data-exit]'), false);
  assert.equal(await dialogOpen(page), true);
  await page.keyboard.press('Escape');

  // not a second time on this page, nor on the next page of the same visitor
  await mouseOutTop(page);
  assert.equal(await dialogOpen(page, '[data-exit]'), false, 'not twice');
  // the next page of the same visitor: the same page in another copy when the site has one
  await page.goto(`${ORIGIN}${REGIONAL[0]?.prefix ?? ''}/styleguide/cta/`);
  await scrollFraction(page, 0.3);
  await mouseOutTop(page);
  assert.equal(await dialogOpen(page, '[data-exit]'), false, 'not again the same day');

  // a day later it may open again
  await page.evaluate(() => localStorage.setItem('site-exit-popup-shown', String(Date.now() - 25 * 3600 * 1000)));
  await page.goto(GUIDE);
  await scrollFraction(page, 0.3);
  await mouseOutTop(page);
  assert.equal(await dialogOpen(page, '[data-exit]'), true, 'a day later');
  await page.keyboard.press('Escape');
  assert.equal(await dialogOpen(page, '[data-exit]'), false, 'Escape closes it');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the exit popup stays away on touch screens, narrow windows, the contact page and the thank-you page', async () => {
  const touch = await open(GUIDE, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });
  await scrollFraction(touch.page, 0.3);
  await mouseOutTop(touch.page);
  assert.equal(await dialogOpen(touch.page, '[data-exit]'), false, 'touch');
  await touch.context.close();

  const narrow = await open(GUIDE, { viewport: { width: 800, height: 800 } });
  await scrollFraction(narrow.page, 0.3);
  await mouseOutTop(narrow.page);
  assert.equal(await dialogOpen(narrow.page, '[data-exit]'), false, 'a narrow window');
  await narrow.context.close();

  const html = await (await fetch(GUIDE)).text();
  for (const route of [site.booking.contactPath, '/thank-you/']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.route(`${ORIGIN}${route}`, (r) => r.fulfill({ contentType: 'text/html', body: html }));
    await page.goto(`${ORIGIN}${route}`);
    await scrollFraction(page, 0.3);
    await mouseOutTop(page);
    assert.equal(await dialogOpen(page, '[data-exit]'), false, route);
    await context.close();
  }
});

test('a page whose exit is false has no exit popup at all', async () => {
  const { context, page, errors } = await open(`${ORIGIN}/styleguide/cta-quiet/`);
  assert.equal(await page.locator('[data-exit]').count(), 0);
  await scrollFraction(page, 0.4);
  await mouseOutTop(page);
  assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open]')), false);
  // the rest still works there: the sticky bar and the dialog
  assert.equal(await isOn(page), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a page with none of the parts starts without an error', async () => {
  const { context, page, errors } = await open(`${ORIGIN}/no-such-page/`);
  assert.equal(await page.locator('[data-sticky-cta]').count(), 0);
  assert.equal(await page.locator('[data-exit]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});
