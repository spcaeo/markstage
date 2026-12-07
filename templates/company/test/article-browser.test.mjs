// The articles area in a real browser: the table of contents marks the section being read, the video's player appears
// only after a click (and nothing reaches the network before it), a stacked table is cards on a phone, a heading's
// copy button copies its address, and a link card opens on hover. The test serves the built site from its own local
// server and blocks every request that leaves 127.0.0.1.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const POST = '/guides/article-style-guide/';

let server;
let base;
let browser;

before(async () => {
  execFileSync('npx', ['astro', 'build'], { cwd: root, stdio: 'pipe' });
  server = http.createServer((req, res) => {
    let file = path.join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!file.startsWith(dist) || !fs.existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: 'chrome' });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
});

/** A page whose requests leaving this machine are blocked and recorded. */
async function open(url, { width = 1280, height = 900, reducedMotion = 'no-preference' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const page = await ctx.newPage();
  const outside = [];
  const errors = [];
  await page.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(base)) return route.continue();
    outside.push(u);
    return route.abort();
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + url, { waitUntil: 'networkidle' });
  return { page, ctx, outside, errors };
}

test('"On this page" marks the section in view as the reader scrolls', async () => {
  const { page, ctx, errors } = await open(POST);
  try {
    const first = await page.locator('.read__sticky [data-toc-link]').first().getAttribute('data-toc-link');
    assert.equal(await page.locator('.read__sticky .toc__link.is-active').getAttribute('data-toc-link'), first, 'the first section is marked at the top');
    for (const id of ['tables', 'video', 'questions-and-answers']) {
      await page.evaluate((target) => {
        const h = document.getElementById(target);
        scrollTo(0, h.getBoundingClientRect().top + scrollY - innerHeight * 0.2);
      }, id);
      await page.waitForFunction((target) => document.querySelector('.read__sticky .toc__link.is-active')?.getAttribute('data-toc-link') === target, id, { timeout: 4000 });
    }
    assert.equal(await page.locator('.read__sticky .toc__link.is-active').count(), 1, 'only one entry is marked');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('the video player appears only after a click, and nothing reaches the network before it', async () => {
  const { page, ctx, outside } = await open(POST);
  try {
    const block = page.locator('[data-video-block]').first();
    await block.scrollIntoViewIfNeeded();
    assert.equal(await block.locator('iframe').count(), 0, 'no player yet');
    assert.deepEqual(outside, [], 'no request left this machine while the page loaded');
    await block.locator('[data-video-play]').click();
    const frame = block.locator('iframe');
    assert.equal(await frame.count(), 1, 'the player is made on the click');
    const src = await frame.getAttribute('src');
    assert.ok(src.startsWith('https://www.youtube-nocookie.com/embed/xxxxxxxxxxx?'), `the no-cookie host: ${src}`);
    assert.ok(!/[?&]start=/.test(src), 'from the start');
    assert.ok(outside.some((u) => u.startsWith('https://www.youtube-nocookie.com/')), 'the (blocked) request is the click\'s');
    // a chapter moves the player to its moment
    await block.locator('[data-seek="150"]').click();
    assert.ok((await frame.getAttribute('src')).includes('start=150'), 'a chapter sets the start time');
    assert.equal(await frame.count(), 1, 'still one player');
  } finally {
    await ctx.close();
  }
});

test('a chapter clicked before the player exists starts the player at that moment', async () => {
  const { page, ctx } = await open(POST);
  try {
    const block = page.locator('[data-video-block]').first();
    await block.locator('[data-seek="65"]').click();
    assert.ok((await block.locator('iframe').getAttribute('src')).includes('start=65'));
  } finally {
    await ctx.close();
  }
});

test('on a phone: no sideways scroll, a stacked table is cards and a wide table scrolls in its box', async () => {
  const { page, ctx } = await open(POST, { width: 360, height: 780 });
  try {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page does not scroll sideways');
    const stacked = page.locator('.table-box--stack').first();
    await stacked.scrollIntoViewIfNeeded();
    assert.equal(await stacked.locator('tbody tr').first().evaluate((el) => getComputedStyle(el).display), 'block', 'a row is a card');
    assert.ok((await stacked.locator('tbody td').nth(1).evaluate((el) => getComputedStyle(el, '::before').content)).includes('Where it is written'), 'the card shows the column head over the value');
    const wide = page.locator('.table-box:not(.table-box--stack)').first();
    await wide.scrollIntoViewIfNeeded();
    assert.equal(await wide.locator('.table-wrap').evaluate((el) => getComputedStyle(el).overflowX), 'auto');
  } finally {
    await ctx.close();
  }
});

test('on a desktop a stacked table stays a table and number columns line up on the right', async () => {
  const { page, ctx } = await open(POST);
  try {
    const stacked = page.locator('.table-box--stack').first();
    assert.equal(await stacked.locator('tbody tr').first().evaluate((el) => getComputedStyle(el).display), 'table-row');
    const cell = page.locator('td.num', { hasText: '1,000' });
    assert.equal(await cell.evaluate((el) => getComputedStyle(el).textAlign), 'right');
  } finally {
    await ctx.close();
  }
});

test('a heading copy button copies the heading\'s full address and shows a tick', async () => {
  const { page, ctx } = await open(POST);
  try {
    const h = page.locator('h2#tables');
    await h.scrollIntoViewIfNeeded();
    await h.hover();
    const button = h.locator('.h-link');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('h2#tables .h-link')).opacity === '1', null, { timeout: 3000 });
    await button.click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `https://www.example.com${POST}#tables`);
    assert.ok(await button.evaluate((el) => el.hasAttribute('data-done')), 'a tick follows the copy');
  } finally {
    await ctx.close();
  }
});

test('hovering an internal link opens its card; an outside link shows its domain, and nothing is fetched from it', async () => {
  const { page, ctx, outside } = await open(POST);
  try {
    const link = page.locator('.post__body a[href="/guides/how-to-plan-a-rollout/"]').first();
    await link.scrollIntoViewIfNeeded();
    await link.hover();
    const card = page.locator('#lc-card.is-shown');
    await card.waitFor({ timeout: 4000 });
    assert.ok((await card.textContent()).includes('How to plan a rollout'), 'the target\'s title');
    await page.mouse.move(5, 5);
    await page.locator('#lc-card.is-shown').waitFor({ state: 'detached', timeout: 4000 });
    const ext = page.locator('.post__body a[href="https://www.example.org/"]').first();
    await ext.hover();
    await page.locator('#lc-card.is-shown').waitFor({ timeout: 4000 });
    assert.ok((await page.locator('#lc-card [data-lc-domain]').textContent()).includes('example.org'));
    assert.deepEqual(outside, []);
    await page.keyboard.press('Escape');
    await page.locator('#lc-card.is-shown').waitFor({ state: 'detached', timeout: 4000 });
  } finally {
    await ctx.close();
  }
});

test('the FAQ opens, "Expand all" opens every question, and the page is safe with reduced motion', async () => {
  const { page, ctx, errors } = await open(POST, { reducedMotion: 'reduce' });
  try {
    const faq = page.locator('[data-faq]');
    await faq.scrollIntoViewIfNeeded();
    await faq.locator('summary').first().click();
    assert.ok(await faq.locator('details').first().evaluate((el) => el.open));
    await faq.locator('[data-faq-all]').click();
    assert.equal(await faq.locator('details[open]').count(), 3);
    assert.equal((await faq.locator('[data-faq-all] span').textContent()).trim(), 'Collapse all');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('the article script is safe on a page that has none of its parts', async () => {
  const { page, ctx, errors } = await open('/author/');
  try {
    assert.equal(await page.locator('[data-toc-link], [data-video-block], [data-table-box]').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});
