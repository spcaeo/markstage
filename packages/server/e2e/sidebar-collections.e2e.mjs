// The sidebar and Home list every kind of content (public issue 31), in a real browser at 1440 against a real server:
// under Content, Pages first, then Blog posts, then every other data collection that has addresses (services, a
// portfolio), each with its own name and its number of entries; data without addresses (authors) is not there, and a
// collection with `menu: false` (docs/CONFIG.md) is not there either, yet it opens by its address and the search finds
// it. A site with many collections keeps a working sidebar: it scrolls, and the last kind opens. Checked in the light
// and the dark theme. The browser opened here is closed in `after`.
//
//   npm run test:e2e -w packages/server        (part of `npm test`; e2e/run.mjs)
//
// Ports: the Library's (support.mjs LIBRARY_PORTS), as the other pages tests do: the files run one at a time.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { clientConfig, normalizeConfig } from '@markstage/core/site-config';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { addUser, fakeCodec, makeFixture } from '../test/helpers.mjs';
import { buildEditor } from './build-editor.mjs';
import { LIBRARY_PORTS, pw, skip, blank } from './support.mjs';

const [PORT, PREVIEW_PORT] = LIBRARY_PORTS;
const DEV_PORTS = [LIBRARY_PORTS[2], LIBRARY_PORTS.at(-1)];
const BASE = `http://127.0.0.1:${PORT}`;

const json = (id, label, more = {}) => ({ id, label, format: 'json', dir: `src/content/${id}`, ...more });
const MANY = Array.from({ length: 12 }, (_, i) => json(`kind${i + 1}`, `Kind number ${i + 1}`, { url: `/kind${i + 1}/{id}/` }));
const SITE = {
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' },
    json('services', 'Services', { url: '/services/{id}/' }),
    json('pages', 'Pages', { url: '{uri}' }),
    json('team', 'Hire pages', { url: '/hire/{id}/', menu: false }),
    json('people', 'Authors'),
    ...MANY,
  ],
};
const entry = (id, title, more = {}) => `${JSON.stringify({ id, title, ...more }, null, 2)}\n`;
const COUNTS = { services: 2, team: 1, people: 1, kind12: 1 };

const FAKE_DEV = `import http from 'node:http';
http.createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><title>x</title><body>page</body>')).listen(Number(process.argv[2]), '127.0.0.1');
`;

describe('the sidebar lists every kind of content: data collections with addresses too, `menu: false` ones not', { skip, timeout: 240_000 }, () => {
  let fx, app, browser, ctx, page, owner;
  const nav = () => page.locator('.ms-nav');
  const items = () => page.locator('.ms-nav [aria-label="Content"] a.ms-nav__item');
  /** [label, count] of each item of the Content group that is a list of entries */
  const lists = async () => (await items().evaluateAll((els) => els.filter((a) => a.getAttribute('href')?.startsWith('#/entries')).map((a) => [a.querySelector('.ms-nav__label').textContent, a.querySelector('.ms-nav__count')?.textContent ?? '']))) ;

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), `export default ${JSON.stringify(SITE, null, 2)};\n`);
    for (const c of SITE.collections) fs.mkdirSync(path.join(fx.site, c.dir), { recursive: true });
    const put = (c, id, text) => (fs.mkdirSync(path.join(fx.site, 'src/content', c), { recursive: true }), fs.writeFileSync(path.join(fx.site, 'src/content', c, `${id}.json`), text));
    put('services', 'web-design', entry('web-design', 'Web design'));
    put('services', 'seo', entry('seo', 'Search help'));
    put('team', 'engineers', entry('engineers', 'Hire engineers'));
    put('people', 'ann', entry('ann', 'Ann Example'));
    put('kind12', 'one', entry('one', 'The last kind'));
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Content kinds');
    const full = clientConfig(normalizeConfig(SITE, fx.site));
    assert.equal(full.collections.find((c) => c.id === 'team').menu, false, 'the config carries it to the editor');
    const editorDir = await buildEditor(path.join(fx.run, 'editor'), { api: '/markstage/api/', siteName: 'Test site', collections: full.collections, compat: null, canvas: { articleClass: '', bodyClass: '' } });
    fs.copyFileSync(new URL('../../editor/dist/preview-agent.js', import.meta.url), path.join(editorDir, 'preview-agent.js'));
    const fake = path.join(fx.run, 'fake-dev.mjs');
    fs.writeFileSync(fake, FAKE_DEV);
    const config = loadConfig({
      env: { MARKSTAGE_DATA_DIR: fx.data, NODE_ENV: 'test' },
      overrides: { port: PORT, collections: [], editorDir, preview: { origin: `http://127.0.0.1:${PREVIEW_PORT}`, port: PREVIEW_PORT, ports: DEV_PORTS, command: [process.execPath, fake, '{port}'], settleFile: null, settleMs: 50 } },
    });
    app = await createMarkstage(config, { codec: fakeCodec });
    await app.listen(PORT, '127.0.0.1');
    app.backup.stop();
    owner = await addUser(app, { email: 'owner@example.test', name: 'Olive Owner', role: 'owner', password: `t-${crypto.randomBytes(12).toString('base64url')}` });
    browser = await pw.chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1440, height: 800 }, colorScheme: 'light' });
    page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await blank(page);
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent('#/')}`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await nav().waitFor();
  });
  after(async () => {
    await ctx?.close();
    await browser?.close();
    await app?.close();
  });

  test('Content lists Pages, Blog posts, then Services and the other kinds with their own names and counts; Hire pages and Authors are not there', async () => {
    await page.waitForFunction(() => document.querySelectorAll('.ms-nav [aria-label="Content"] .ms-nav__count:not([hidden])').length >= 3);
    const rows = await lists();
    assert.deepEqual(rows.slice(0, 3), [['Pages', '1'], ['Blog posts', '4'], ['Services', String(COUNTS.services)]]);
    assert.equal(rows.length, 3 + MANY.length, 'every kind with addresses, once');
    assert.deepEqual(rows.at(-1), ['Kind number 12', String(COUNTS.kind12)]);
    const names = rows.map((r) => r[0]);
    assert.ok(!names.includes('Hire pages') && !names.includes('Authors'), 'data without addresses and menu: false stay out');
  });

  test('a kind opens its own list; a hidden one still opens by its address and the search finds it', async () => {
    await items().filter({ hasText: 'Services' }).click();
    await page.waitForURL((u) => u.hash.includes('c=services'));
    await page.getByText('Web design').locator('visible=true').first().waitFor();
    await items().filter({ hasText: 'Services' }).getAttribute('aria-current').then((v) => assert.equal(v, 'page'));
    await page.goto(`${BASE}/markstage/#/entries?c=team`);
    await page.getByText('Hire engineers').locator('visible=true').first().waitFor();
    // the search (⌘K) lists it by its title
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('dialog.ms-pal[open] input').fill('Hire engineers');
    await page.locator('dialog.ms-pal[open] .ms-pal__row').filter({ hasText: 'Hire engineers' }).first().waitFor();
    await page.keyboard.press('Escape');
  });

  test('Home keeps working; a site with many kinds scrolls its sidebar and the last kind opens', async () => {
    await page.goto(`${BASE}/markstage/#/`);
    await page.locator('.ms-home').waitFor();
    const last = items().filter({ hasText: 'Kind number 12' });
    assert.equal(await nav().evaluate((el) => el.scrollHeight > el.clientHeight), true, 'more than fits: the sidebar scrolls');
    await last.scrollIntoViewIfNeeded();
    await page.evaluate(() => scrollTo(0, 0));
    assert.equal(await last.isVisible(), true);
    await last.click();
    await page.waitForURL((u) => u.hash.includes('c=kind12'));
    await page.getByText('The last kind').locator('visible=true').first().waitFor();
  });

  for (const scheme of ['light', 'dark']) {
    test(`the sidebar reads well in the ${scheme} theme`, async () => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.evaluate((s) => localStorage.setItem('markstage:theme', s), scheme);
      await page.goto(`${BASE}/markstage/#/entries?c=services`);
      await page.reload();
      await items().first().waitFor();
      await page.evaluate(() => scrollTo(0, 0));
      const colours = await items().filter({ hasText: 'Services' }).evaluate((a) => {
        const rgb = (v) => v.match(/[\d.]+/g).slice(0, 3).map(Number);
        const bg = getComputedStyle(document.querySelector('.ms-nav')).backgroundColor;
        return { text: rgb(getComputedStyle(a.querySelector('.ms-nav__label')).color), bg: rgb(bg) };
      });
      const lum = ([r, g, b]) => [r, g, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const [a, b] = [lum(colours.text), lum(colours.bg)].sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `the item's text has contrast in the ${scheme} theme`);
      // the drawer's padding slides in over 200 ms: the picture waits for it
      if (process.env.MARKSTAGE_E2E_SHOTS) await page.waitForTimeout(500);
      if (process.env.MARKSTAGE_E2E_SHOTS) await page.screenshot({ path: path.join(process.env.MARKSTAGE_E2E_SHOTS, `sidebar-${scheme}.png`) });
    });
  }
});
