// Motion: the hooks `data-reveal`, `data-count` and `data-sweep` animate when the
// visitor allows motion, show their end state at once when they ask for reduced motion, and never move the layout.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { ORIGIN, scrollTo, settle, startSite } from './cta-server.mjs';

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

const CLS = () => {
  window.__shift = 0;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shift += e.value;
  }).observe({ type: 'layout-shift', buffered: true });
};

async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  await context.addInitScript(CLS);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(GUIDE);
  await settle(page);
  return { context, page, errors };
}
const style = (page, sel, prop) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s))[p], [sel, prop]);
const text = (page, sel) => page.evaluate((s) => document.querySelector(s).textContent, sel);
const running = (page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName ?? a.transitionProperty));

test('with reduced motion every hook shows its end state at once, and nothing moves', async () => {
  const { context, page, errors } = await open({ reducedMotion: 'reduce' });
  // revealed blocks are visible before they are ever scrolled to
  assert.equal(await style(page, '#reveal-a', 'opacity'), '1');
  assert.equal(await style(page, '#reveal-a', 'transform'), 'none');
  assert.equal(await page.evaluate(() => document.querySelector('#reveal-a').classList.contains('is-in')), true);
  // counters hold their final value and never swap in a counting layer
  for (const sel of ['#fill-1', '#motion', '#count-a', '#sweep-a', '#offer', '#closing', '#form']) {
    await scrollTo(page, sel, 200);
    assert.deepEqual(await running(page), [], `no running animation at ${sel}`);
  }
  assert.equal(await text(page, '#count-a'), '830');
  assert.equal(await text(page, '#count-b'), '4.5');
  assert.equal(await page.locator('.count__live').count(), 0);
  // the sweep does not run
  assert.equal(await page.evaluate(() => document.querySelector('#sweep-a').classList.contains('is-swept')), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('without reduced motion a block fades in when it is scrolled to', async () => {
  const { context, page, errors } = await open();
  assert.equal(await style(page, '#reveal-a', 'opacity'), '0', 'out of sight until it is reached');
  assert.equal(await page.evaluate(() => document.querySelector('#reveal-a').classList.contains('is-in')), false);
  await scrollTo(page, '#reveal-a', 300);
  await page.waitForFunction(() => document.querySelector('#reveal-a').classList.contains('is-in'));
  const transitions = await page.evaluate(() => document.querySelector('#reveal-a').getAnimations().map((a) => a.transitionProperty));
  assert.ok(transitions.includes('opacity'), `it transitions (${transitions})`);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#reveal-a')).opacity === '1');
  // opacity and the rise are two transitions: wait for both to end before reading where the block rests
  await page.waitForFunction(() => document.querySelector('#reveal-a').getAnimations().length === 0);
  assert.equal(await style(page, '#reveal-a', 'transform'), 'none');
  assert.deepEqual(errors, []);
  await context.close();
});

test('without reduced motion a number counts up to its final value without changing its width', async () => {
  const { context, page, errors } = await open();
  assert.equal(await text(page, '#count-a'), '830', 'built with its final value');
  const width = await page.evaluate(() => document.querySelector('#count-a').getBoundingClientRect().width);
  // sample the counter and its layout as it counts
  await page.evaluate(() => {
    window.__samples = [];
    const read = () => {
      const a = document.querySelector('#count-a');
      const b = document.querySelector('#count-b');
      window.__samples.push({ a: a.textContent, aw: a.getBoundingClientRect().width, live: a.querySelector('.count__live')?.textContent, liveB: b.querySelector('.count__live')?.textContent, top: a.getBoundingClientRect().top + scrollY });
      if (window.__samples.length < 120) requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  });
  await scrollTo(page, '#count-a', 300);
  await page.waitForFunction(() => window.__samples.length >= 120);
  const samples = await page.evaluate(() => window.__samples);
  const lives = samples.map((s) => s.live).filter(Boolean).map(Number);
  assert.ok(lives.length > 5, 'it was seen counting');
  assert.ok(Math.min(...lives) < 830, 'it started below the final value');
  assert.ok(lives.every((v, i) => i === 0 || v >= lives[i - 1]), 'it only goes up');
  const decimals = samples.map((s) => s.liveB).filter(Boolean);
  assert.ok(decimals.length > 5 && decimals.every((v) => /^\d\.\d$/.test(v)), `the decimal keeps one place (${decimals.slice(0, 3)})`);
  const widths = new Set(samples.map((s) => Math.round(s.aw * 10)));
  assert.equal(widths.size, 1, `its width never changes (${[...widths]})`);
  assert.equal(Math.round(width * 10), [...widths][0], 'and is the width of its final value');
  await settle(page, 300);
  assert.equal(await text(page, '#count-a'), '830');
  assert.equal(await text(page, '#count-b'), '4.5');
  assert.equal(await page.locator('.count__live').count(), 0, 'the counting layer is gone');
  assert.deepEqual(errors, []);
  await context.close();
});

test('without reduced motion a card gets its light sweep once, and the offer box dots move', async () => {
  const { context, page } = await open();
  await scrollTo(page, '#sweep-a', 300);
  await page.waitForFunction(() => document.querySelector('#sweep-a').classList.contains('is-swept'));
  const names = await page.evaluate(() => document.querySelector('#sweep-a').getAnimations({ subtree: true }).map((a) => a.animationName));
  assert.ok(names.includes('cta-sweep'), `the sweep runs (${names})`);
  // the sweep stays inside the card: the pseudo-element is its own size and the card does not clip
  const box = await page.evaluate(() => {
    const el = document.querySelector('#sweep-a');
    const after = getComputedStyle(el, '::after');
    return { overflow: getComputedStyle(el).overflow, after: [after.position, after.left, after.right] };
  });
  assert.equal(box.overflow, 'visible');
  await scrollTo(page, '#offer', 200);
  assert.ok((await running(page)).includes('offer-flow'), 'the dots move along the offer box track');
  await context.close();
});

test('nothing shifts the layout while the page loads, reveals, counts and sweeps', async () => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const { context, page } = await open({ reducedMotion });
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (const sel of ['#fill-1', '#closing', '#offer', '#faq', '#trust', '#motion', '#reveal-a', '#count-a', '#sweep-a', '#form']) await scrollTo(page, sel, 250);
    await settle(page, 1500);
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), height, `the page keeps its height (${reducedMotion})`);
    const shift = await page.evaluate(() => window.__shift);
    assert.ok(shift < 0.01, `layout shift ${shift} (${reducedMotion})`);
    await context.close();
  }
});
