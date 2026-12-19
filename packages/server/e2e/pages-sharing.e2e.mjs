// "Search and sharing" of a JSON page in the pages editor (editor src/pages/sharing.ts): a collection that names its
// `seo` and `social` settings gets a button above the page's sections that opens the Google result and the social card
// with their live previews in the panel (ps=1 in the URL), with the same fallbacks as an article (an empty card title
// is the search title, then the page's title). Edits are pending changes saved with ⌘S, and only those keys change in
// the file. Light and dark. A collection that names neither has no button. The browser opened here is closed in `after`.
//
//   npm run test:e2e -w packages/server        (part of `npm test`; e2e/run.mjs)
//
// Ports: the Library's (support.mjs LIBRARY_PORTS), as the other pages tests do: the files run one at a time.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { addUser, fakeCodec, makeFixture } from '../test/helpers.mjs';
import { buildEditor } from './build-editor.mjs';
import { LIBRARY_PORTS, SHOTS, pw, skip, blank } from './support.mjs';

const [PORT, PREVIEW_PORT] = LIBRARY_PORTS;
const DEV_PORTS = [LIBRARY_PORTS[2], LIBRARY_PORTS.at(-1)];
const BASE = `http://127.0.0.1:${PORT}`;
const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../core/test/fixtures/site');

// stands in for `astro dev`: a page's sections, each heading marked as the astro integration marks it
const FAKE_DEV = `import fs from 'node:fs';
import http from 'node:http';
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  for (const f of fs.readdirSync('src/content/pages')) {
    const d = JSON.parse(fs.readFileSync('src/content/pages/' + f, 'utf8'));
    if (d.uri !== url) continue;
    const body = (d.sections ?? []).map((s, i) => '<section data-ms-section="' + i + '" style="min-height:160px;padding:32px 64px;border-bottom:1px solid #ddd"><h2 data-ms-field="sections.' + i + '.value.heading" data-ms-kind="text" style="margin:0;font-size:28px">' + esc(s.value?.heading ?? s.discriminant) + '</h2></section>');
    const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>' + esc(d.title) + '</title></head><body style="margin:0;font:17px/1.55 system-ui;color:#14181f">' + body.join('') + '</body></html>';
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
  }
  res.writeHead(404).end('not found');
}).listen(Number(process.argv[2]), '127.0.0.1');
`;

describe('a JSON page: Search and sharing in the pages editor', { skip, timeout: 240_000 }, () => {
  let fx, app, browser, ctx, page, owner;
  const pass = () => `t-${crypto.randomBytes(12).toString('base64url')}`;
  const file = () => path.join(fx.site, 'src/content/pages/about-us.json');
  const onDisk = () => JSON.parse(fs.readFileSync(file(), 'utf8'));
  const frame = () => page.frameLocator('.msp-frame');
  const params = () => Object.fromEntries(new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? ''));
  const panel = () => page.locator('.msp-panel');
  const shot = async (name) => {
    if (!SHOTS) return;
    for (const s of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: s });
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(SHOTS, `pages-sharing-${name}-${s}.png`) });
    }
    await page.emulateMedia({ colorScheme: 'light' });
  };

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.copyFileSync(path.join(SITE, 'about-us.json'), file());
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'A real page');
    const editorDir = await buildEditor(path.join(fx.run, 'editor'), {
      api: '/markstage/api/',
      siteName: 'Test site',
      siteUrl: 'https://www.example.com',
      collections: [
        { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasUrl: true, titleKey: 'title' },
        {
          id: 'pages',
          label: 'Pages',
          format: 'json',
          dir: 'src/content/pages',
          hasUrl: true,
          titleKey: 'title',
          pageSettings: {
            seo: { title: 'seo.title', description: 'seo.description' },
            social: { title: 'seo.ogTitle', description: 'seo.ogDescription', image: 'seo.ogImage' },
          },
        },
      ],
      compat: null,
      canvas: { articleClass: '', bodyClass: '' },
    });
    fs.copyFileSync(new URL('../../editor/dist/preview-agent.js', import.meta.url), path.join(editorDir, 'preview-agent.js'));
    const fake = path.join(fx.run, 'fake-dev.mjs');
    fs.writeFileSync(fake, FAKE_DEV);
    const config = loadConfig({
      env: { MARKSTAGE_DATA_DIR: fx.data, NODE_ENV: 'test' },
      overrides: { port: PORT, editorDir, preview: { origin: `http://127.0.0.1:${PREVIEW_PORT}`, port: PREVIEW_PORT, ports: DEV_PORTS, command: [process.execPath, fake, '{port}'], settleFile: null, settleMs: 50 } },
    });
    app = await createMarkstage(config, { codec: fakeCodec });
    await app.listen(PORT, '127.0.0.1');
    app.backup.stop();
    owner = await addUser(app, { email: 'owner@example.test', name: 'Olive Owner', role: 'owner', password: pass() });
    browser = await pw.chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light' });
    page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await blank(page);
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent('#/p/pages/about-us')}`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.hash.startsWith('#/p/pages/about-us'));
    await frame().locator('[data-ms-section="0"] h2').waitFor();
    await page.waitForFunction(() => document.querySelector('.ms-status')?.dataset.status !== 'loading');
  });
  after(async () => {
    await ctx?.close();
    await browser?.close();
    await app?.close();
  });

  test('the button opens the Google result and the social card; the URL says so; the card shows the page’s own words', async () => {
    const button = page.getByRole('button', { name: 'Search and sharing' });
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    await button.click();
    await page.waitForURL((u) => decodeURIComponent(u.hash).includes('ps=1'));
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal((await page.locator('.ms-pagepanel .ms-panel__title').textContent()).trim(), 'Search and sharing');
    const seo = panel().locator('[data-setting="seo"]');
    const social = panel().locator('[data-setting="social"]');
    await seo.locator('.ms-serp__title').waitFor();
    const file0 = onDisk();
    assert.equal(await seo.getByLabel('Meta title').inputValue(), file0.seo.title);
    assert.equal(await social.getByLabel('Card title').inputValue(), file0.seo.ogTitle);
    assert.equal(await social.locator('.ms-card__title').textContent(), file0.seo.ogTitle.slice(0, 90));
    assert.equal(await social.locator('.ms-card__host').textContent(), 'www.example.com');
    assert.match(await social.locator('.ms-imgpick__none').textContent(), /default share picture/, 'the card image is the picture picker, with what the page uses while it is empty');
    await shot('open');
  });

  test('an emptied card title falls back to the search title; typing changes the preview at once; ⌘S writes only those keys', async () => {
    const before = onDisk();
    const seo = panel().locator('[data-setting="seo"]');
    const social = panel().locator('[data-setting="social"]');
    await social.getByLabel('Card title').fill('');
    assert.equal(await social.locator('.ms-card__title').textContent(), before.seo.title.slice(0, 90), 'the search title');
    await seo.getByLabel('Meta title').fill('About Example Co');
    assert.equal(await social.locator('.ms-card__title').textContent(), 'About Example Co', 'the card follows the search title');
    assert.equal(await seo.locator('.ms-serp__title').textContent(), 'About Example Co');
    await social.getByLabel('Card description').fill('A short word for the card.');
    assert.equal(await social.locator('.ms-card__desc').textContent(), 'A short word for the card.');
    await page.locator('.ms-status[data-status="dirty"]').waitFor();
    await page.locator('.msp-outline').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('.ms-status[data-status="saved"]').waitFor();
    const now = onDisk();
    assert.equal(now.seo.title, 'About Example Co');
    assert.equal(now.seo.ogDescription, 'A short word for the card.');
    assert.equal(now.seo.ogTitle, '', 'an emptied card title is saved empty: the page’s search title is used');
    assert.deepEqual({ ...now, seo: { ...now.seo, title: null, ogDescription: null, ogTitle: null }, modified: null }, { ...before, seo: { ...before.seo, title: null, ogDescription: null, ogTitle: null }, modified: null }, 'nothing else changed');
    await shot('saved');
  });

  test('a section opened takes the panel back; the button opens the settings again; Back and a reload keep the state', async () => {
    const button = page.getByRole('button', { name: 'Search and sharing' });
    await page.locator('.msp-sec__main').first().click();
    await page.waitForURL((u) => !decodeURIComponent(u.hash).includes('ps=1') && decodeURIComponent(u.hash).includes('sec=0'));
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    assert.match((await page.locator('.ms-pagepanel .ms-panel__title').textContent()).trim(), /section$/);
    await button.click();
    assert.equal(params().ps, '1');
    assert.equal(params().sec, undefined);
    await page.reload();
    await page.getByRole('button', { name: 'Search and sharing' }).waitFor();
    await panel().locator('[data-setting="social"]').waitFor();
    assert.equal(await panel().locator('[data-setting="seo"]').getByLabel('Meta title').inputValue(), 'About Example Co', 'what was saved');
    await page.goBack();
    await page.waitForURL((u) => !decodeURIComponent(u.hash).includes('ps=1'));
    await page.getByRole('button', { name: 'Search and sharing' }).click();
    await page.getByRole('button', { name: 'Search and sharing' }).click();
    await page.waitForURL((u) => !decodeURIComponent(u.hash).includes('ps=1'));
  });
});
