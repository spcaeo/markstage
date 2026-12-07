// The site's settings as a real page (config `settings: {collection, entry, page, parts}`, docs/SETTINGS-PAGE.md), in a
// real browser at 1440 against a real server whose preview draws a page showing the header, the footer and a pop-up
// with the fields marked: the settings entry opens on that page (#/p/settings/site); the outline lists the named parts
// (no sections, no "Add section"); text inside a part is typed in place and saved as that one change; a part's other
// fields are in the side panel; a field the page marks outside the parts (the entry's SEO, a section) is not taken.
// The browser opened here is closed in `after`.
//
//   npm run test:e2e -w packages/server        (part of `npm test`; e2e/run.mjs)
//
// Ports: the Library's (support.mjs LIBRARY_PORTS), as the other pages tests reuse them: the files run one at a time.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { addUser, fakeCodec, makeFixture } from '../test/helpers.mjs';
import { buildEditor } from './build-editor.mjs';
import { LIBRARY_PORTS, pw, skip, blank } from './support.mjs';

const [PORT, PREVIEW_PORT] = LIBRARY_PORTS;
const DEV_PORTS = [LIBRARY_PORTS[2], LIBRARY_PORTS.at(-1)];
const BASE = `http://127.0.0.1:${PORT}`;

const SITE_CONFIG = `export default {
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', fields: { url: 'uri' } },
    { id: 'settings', label: 'Settings', format: 'json', dir: 'src/content/settings' },
  ],
  settings: { collection: 'settings', entry: 'site', page: '/', parts: { header: 'Header', footer: 'Footer', popups: 'Pop-ups' } },
};
`;
const SETTINGS = `{
  "title": "Site",
  "header": {
    "note": "Open 9 to 5",
    "cta": { "text": "Book a call", "href": "/contact/" }
  },
  "footer": {
    "text": "Copyright Example Co",
    "phone": "555 0100"
  },
  "popups": {
    "quote": { "title": "Get a quote" }
  },
  "seo": { "title": "Example site" }
}
`;

// stands in for `astro dev`: the page shows the header, the footer and a pop-up from the settings file, each field marked
// as the astro integration marks it (a page that also marks the entry's own SEO title, which the editor must not take)
const FAKE_DEV = `import fs from 'node:fs';
import http from 'node:http';
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
http.createServer((req, res) => {
  if (req.url.split('?')[0] !== '/') return res.writeHead(404).end('not found');
  const d = JSON.parse(fs.readFileSync('src/content/settings/site.json', 'utf8'));
  const html = '<!doctype html><html><head><title>Home</title></head><body style="margin:0;font:17px system-ui">'
    + '<header style="padding:24px 64px"><p data-ms-field="header.note" data-ms-kind="text">' + esc(d.header.note) + '</p>'
    + '<a href="#" data-ms-field="header.cta" data-ms-kind="link">' + esc(d.header.cta.text) + '</a></header>'
    + '<main style="min-height:300px;padding:24px 64px"><h1 data-ms-field="seo.title" data-ms-kind="text">' + esc(d.seo?.title) + '</h1></main>'
    + '<div style="padding:24px 64px"><h2 data-ms-field="popups.quote.title" data-ms-kind="text">' + esc(d.popups.quote.title) + '</h2></div>'
    + '<footer style="padding:24px 64px"><p data-ms-field="footer.text" data-ms-kind="text">' + esc(d.footer.text) + '</p></footer></body></html>';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
}).listen(Number(process.argv[2]), '127.0.0.1');
`;

describe('the site’s settings as a real page: the header, footer and pop-ups edited where they stand', { skip, timeout: 180_000 }, () => {
  let fx, app, browser, ctx, page, owner;
  const pass = () => `t-${crypto.randomBytes(12).toString('base64url')}`;
  const file = () => path.join(fx.site, 'src/content/settings/site.json');
  const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8'));
  const frame = () => page.frameLocator('.msp-frame');
  const status = (s) => page.locator(`.ms-status[data-status="${s}"]`);
  const panel = () => page.locator('.ms-panel.is-open');

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.mkdirSync(path.join(fx.site, 'src/content/settings'), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG);
    fs.writeFileSync(file(), SETTINGS);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Site settings');
    const editorDir = await buildEditor(path.join(fx.run, 'editor'), {
      api: '/markstage/api/',
      siteName: 'Test site',
      collections: [
        { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasUrl: true, titleKey: 'title' },
        { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', hasUrl: true },
        { id: 'settings', label: 'Settings', format: 'json', dir: 'src/content/settings', hasUrl: false },
      ],
      settings: { collection: 'settings', entry: 'site', page: '/', parts: [{ key: 'header', label: 'Header' }, { key: 'footer', label: 'Footer' }, { key: 'popups', label: 'Pop-ups' }] },
      compat: null,
      canvas: { articleClass: '', bodyClass: '' },
    });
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
    owner = await addUser(app, { email: 'owner@example.test', name: 'Olive Owner', role: 'owner', password: pass() });
    browser = await pw.chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
  });
  after(async () => {
    await ctx?.close();
    await browser?.close();
    await app?.close();
  });

  async function open() {
    const hash = '#/p/settings/site';
    await ctx.clearCookies();
    await blank(page);
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent(hash)}`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.hash.startsWith('#/p/settings/site'));
    await frame().locator('[data-ms-field="footer.text"]').waitFor();
    await page.waitForFunction(() => document.querySelector('.msp-frame')?.contentWindow && document.querySelector('.ms-status')?.dataset.status !== 'loading');
  }

  test('the settings entry opens on its page: the outline lists the named parts, and no sections to add', async () => {
    await open();
    const parts = await page.locator('.msp-outline [data-part]').evaluateAll((els) => els.map((e) => [e.dataset.part, e.textContent.trim()]));
    assert.deepEqual(parts, [['header', 'Header'], ['footer', 'Footer'], ['popups', 'Pop-ups']]);
    assert.equal(await page.locator('.msp-outline__add').count(), 0, 'no Add section');
  });

  test('the More menu leads to it, from any entry', async () => {
    await open();
    await page.goto(`${BASE}/markstage/#/e/posts/hello-world`);
    await page.locator('.ProseMirror').waitFor();
    await page.locator('[data-more]').click();
    await page.getByRole('menuitem', { name: 'Edit header, footer, pop-ups' }).click();
    await page.waitForURL((u) => u.hash.startsWith('#/p/settings/site'));
  });

  test('text on the page inside a part is typed in place and saved as that one change', async () => {
    const before = saved();
    const el = frame().locator('[data-ms-field="footer.text"]');
    await el.click();
    assert.equal(await el.getAttribute('contenteditable'), 'plaintext-only');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Copyright Example Co 2027');
    await status('dirty').waitFor();
    await page.locator('.msp-outline').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ControlOrMeta+s');
    await status('saved').waitFor();
    assert.deepEqual(saved(), { ...before, footer: { ...before.footer, text: 'Copyright Example Co 2027' } });
    assert.equal(fs.readFileSync(file(), 'utf8'), SETTINGS.replace('Copyright Example Co', 'Copyright Example Co 2027'), 'only that text changed in the file');
  });

  test('a part’s fields are in the panel: picking a part opens them, and a change there is saved', async () => {
    await open();
    await page.locator('.msp-outline [data-part="header"]').click();
    await panel().waitFor();
    assert.equal(await panel().locator('.ms-panel__title').innerText(), 'Header');
    assert.equal(await panel().locator('[data-path="header.note"] input, [data-path="header.note"] textarea').inputValue(), 'Open 9 to 5');
    assert.equal(await panel().locator('[data-path="footer.text"]').count(), 0, 'only this part’s fields');
    await panel().locator('[data-path="header.note"] input, [data-path="header.note"] textarea').fill('Open 8 to 6');
    await status('dirty').waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    await status('saved').waitFor();
    assert.equal(saved().header.note, 'Open 8 to 6');
  });

  test('a click on a link of the page opens its part, and its field', async () => {
    await open();
    await frame().locator('[data-ms-field="header.cta"]').click();
    await page.waitForFunction(() => document.querySelector('.msp-outline [data-part="header"][aria-current]'));
    assert.equal(await panel().locator('.ms-panel__title').innerText(), 'Header');
    assert.match(decodeURIComponent(page.url()), /f=header\.cta/);
    assert.equal(await panel().locator('[data-path="header.cta"] input').first().inputValue(), 'Book a call');
  });

  test('a field the page marks outside the parts (the entry’s SEO title) is not taken', async () => {
    await open();
    const before = fs.readFileSync(file(), 'utf8');
    const h1 = frame().locator('[data-ms-field="seo.title"]');
    await h1.click();
    await page.keyboard.type('xyz');
    await page.waitForTimeout(500);
    assert.equal(fs.readFileSync(file(), 'utf8'), before);
    assert.equal(await status('dirty').count(), 0);
  });
});
