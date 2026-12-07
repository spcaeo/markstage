// One failure must not leave the page blank or half dead: with the page's script blocked every block is visible, with
// one area's start function throwing the other areas still start (and the error is reported in the console), and a
// printed page shows every block.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { ensureBuilt, serveDist } from './pages-helpers.mjs';
import { serve } from './seo-support/serve.mjs';
import { buildCopy, editFile } from './throwaway.mjs';

let server;
let browser;
before(async () => {
  ensureBuilt();
  server = await serveDist();
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Every [data-reveal] block as the visitor sees it: how many there are and how many are not fully opaque. */
const revealState = (page) =>
  page.evaluate(() => {
    const blocks = [...document.querySelectorAll('[data-reveal]')];
    return { total: blocks.length, hidden: blocks.filter((b) => getComputedStyle(b).opacity !== '1').length };
  });

test('with the page\'s script file blocked, every block is visible', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    // the module script (and everything it imports) lives under /_astro/ and ends in .js
    await page.route(/\/_astro\/.*\.js$/, (route) => route.abort());
    await page.goto(`${server.origin}/`, { waitUntil: 'load' });
    const state = await revealState(page);
    assert.ok(state.total >= 10, `the home page has reveal blocks (${state.total})`);
    assert.equal(state.hidden, 0, `blocks hidden although the script never ran: ${state.hidden} of ${state.total}`);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('reveal-on')), false, 'nothing switched hiding on');
  } finally {
    await context.close();
  }
});

test('with the script running, blocks below the first screen wait to be scrolled to, and the first screen shows', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
  try {
    const page = await context.newPage();
    await page.goto(`${server.origin}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.classList.contains('reveal-on'));
    const state = await page.evaluate(() => {
      const blocks = [...document.querySelectorAll('[data-reveal]')];
      const inFirstScreen = blocks.filter((b) => b.getBoundingClientRect().top < innerHeight);
      return { waiting: blocks.filter((b) => !b.classList.contains('is-in')).length, firstScreenHidden: inFirstScreen.filter((b) => !b.classList.contains('is-in')).length };
    });
    assert.ok(state.waiting > 0, 'the reveal still works: some blocks wait for the scroll');
    assert.equal(state.firstScreenHidden, 0, 'nothing on the first screen waits');
  } finally {
    await context.close();
  }
});

test('in print media every block is visible, scrolled to or not', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
  try {
    const page = await context.newPage();
    await page.goto(`${server.origin}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.classList.contains('reveal-on'));
    // hiding switches on without a fade: the blocks below the fold are at opacity 0 at once
    const before = await revealState(page);
    assert.ok(before.hidden > 0, 'on screen, blocks below the fold are hidden before they are reached');
    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate(() => {
      const blocks = [...document.querySelectorAll('[data-reveal]')];
      return { total: blocks.length, hidden: blocks.filter((b) => getComputedStyle(b).opacity !== '1' || getComputedStyle(b).transform !== 'none').length };
    });
    assert.equal(printed.hidden, 0, `blocks hidden in print: ${printed.hidden} of ${printed.total}`);
  } finally {
    await context.close();
  }
});

test('when one area\'s start function throws, the others still start and the error is reported', async () => {
  // a throwaway copy whose menu code breaks at once
  const copy = buildCopy((dir) =>
    editFile(dir, 'src/components/header/client.ts', (text) => text.replace(/export function initChrome\(\)([^{]*)\{/, (m) => `${m}\n  throw new Error('test: the menu code broke');`)),
  );
  const copyServer = await serve(copy.dist);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
  try {
    const page = await context.newPage();
    const logged = [];
    page.on('console', (m) => m.type() === 'error' && logged.push(m.text()));
    await page.goto(`${copyServer.url}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.classList.contains('reveal-on'), null, { timeout: 5000 });
    assert.ok(logged.some((l) => l.includes('[site] chrome did not start')), `the error is reported in the console: ${JSON.stringify(logged)}`);
    // motion ran: the reveal is on, and the first screen shows
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('[data-reveal]')].filter((b) => b.getBoundingClientRect().top < innerHeight).every((b) => b.classList.contains('is-in'))), true);
    // calls to action ran: a click opens the booking dialog
    await page.locator('[data-cta]:not([data-cta-dialog] *)').first().click();
    assert.equal(await page.evaluate(() => document.querySelector('[data-cta-dialog]').open), true, 'the booking dialog opens although the menu code broke');
  } finally {
    await context.close();
    await copyServer.close();
    copy.cleanup();
  }
});
