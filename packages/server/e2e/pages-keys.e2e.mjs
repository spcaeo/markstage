// The editor's keys keep working after the person clicks the page in the pages editor (public issue 33). The page is
// a frame, so a key pressed there never reaches the editor's own window: undo (⌘Z / Ctrl+Z), redo (⇧⌘Z, Ctrl+Y), the
// search (⌘K) and the guide (?) are passed back by the page agent. In a real browser against a real server whose
// preview draws an author page: a bio changed in the Details panel, a click on an empty part of the page, then ⌘Z
// takes the change back and ⇧⌘Z / Ctrl+Y brings it back; ⌘K opens the search from the page. While text is typed on the
// page itself the browser's own undo has it: the panel's earlier change is not undone with it (no double undo).
// The browser opened here is closed in `after`.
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

const PEOPLE = {
  id: 'people',
  label: 'Authors',
  format: 'json',
  dir: 'src/content/authors',
  url: '/author/{id}/',
  fields: { title: 'name' },
  settings: [
    { type: 'text', key: 'name', label: 'Name' },
    { type: 'textarea', key: 'bio', label: 'Bio' },
    { type: 'image', key: 'avatar', label: 'Photo' },
  ],
};
const SITE = {
  authors: true,
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', fields: { url: 'uri' } },
    PEOPLE,
  ],
};
const ANN = '{\n  "id": "ann",\n  "name": "Ann Example",\n  "designation": "Editor",\n  "bio": "Writes about data.",\n  "avatar": "2024/ann.png",\n  "email": "ann@example.com"\n}\n';

// stands in for `astro dev`: the author page shows the name, the bio and the photo, each marked as the binders mark a
// top-level field (bind('name'), bind('avatar', 'image')); the email is on the page but not declared
const FAKE_DEV = `import fs from 'node:fs';
import http from 'node:http';
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
http.createServer((req, res) => {
  const m = /^\\/author\\/([a-z0-9-]+)\\/$/.exec(req.url.split('?')[0]);
  if (!m || !fs.existsSync('src/content/authors/' + m[1] + '.json')) return res.writeHead(404).end('not found');
  const d = JSON.parse(fs.readFileSync('src/content/authors/' + m[1] + '.json', 'utf8'));
  const html = '<!doctype html><html><head><title>' + esc(d.name) + '</title></head><body style="margin:0;font:17px system-ui">'
    + '<main style="min-height:600px;padding:48px 64px">'
    + '<img data-ms-field="avatar" data-ms-kind="image" src="/media/' + esc(d.avatar) + '" alt="" style="display:block;width:160px;height:160px;background:#ccd">'
    + '<h1 data-ms-field="name" data-ms-kind="text" style="font-size:40px">' + esc(d.name) + '</h1>'
    + '<p data-ms-field="bio" data-ms-kind="text">' + esc(d.bio) + '</p>'
    + '<p class="email" data-ms-field="email" data-ms-kind="text">' + esc(d.email) + '</p></main></body></html>';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
}).listen(Number(process.argv[2]), '127.0.0.1');
`;


describe('the editor’s keys work after a click on the page (undo, redo, search, guide)', { skip, timeout: 240_000 }, () => {
  let fx, app, browser, ctx, page, owner;
  const frame = () => page.frameLocator('.msp-frame');
  const status = () => page.locator('.ms-status').getAttribute('data-status');
  const bio = () => page.locator('.ms-pagepanel [data-path="bio"] textarea');
  const drawnBio = () => frame().locator('[data-ms-field="bio"]');
  const BIO = 'Writes about data.';
  /** Waits (up to 5 s) until the text of a field drawn in the page is `want`. */
  async function drawn(loc, want, why) {
    let got = '';
    for (let i = 0; i < 50; i++) {
      got = ((await loc.textContent()) ?? '').trim();
      if (got === want) return;
      await page.waitForTimeout(100);
    }
    assert.equal(got, want, why);
  }
  const frameHasFocus = () => page.evaluate(() => document.activeElement?.classList.contains('msp-frame'));

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.mkdirSync(path.join(fx.site, 'src/content/authors'), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), `export default ${JSON.stringify(SITE, null, 2)};\n`);
    fs.writeFileSync(path.join(fx.site, 'src/content/authors/ann.json'), ANN);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'An author');
    const full = clientConfig(normalizeConfig(SITE, fx.site));
    const client = full.collections.find((c) => c.id === 'people');
    const editorDir = await buildEditor(path.join(fx.run, 'editor'), {
      api: '/markstage/api/',
      siteName: 'Test site',
      authors: full.authors,
      collections: [
        { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasUrl: true, titleKey: 'title' },
        { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', hasUrl: true },
        { id: 'people', label: 'Authors', format: 'json', dir: 'src/content/authors', hasUrl: true, titleKey: 'name', pageSettings: client.pageSettings },
      ],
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
    owner = await addUser(app, { email: 'owner@example.test', name: 'Olive Owner', role: 'owner', password: `t-${crypto.randomBytes(12).toString('base64url')}` });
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

  /** Opens the author's page with Details open, changes the bio in the panel, then clicks an empty part of the page. */
  async function changedThenClickedPage() {
    const hash = '#/p/people/ann?ps=details';
    await ctx.clearCookies();
    await blank(page);
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent(hash)}`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await drawnBio().waitFor();
    await bio().waitFor();
    await page.waitForFunction(() => document.querySelector('.ms-status')?.dataset.status === 'saved');
    await bio().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' ZZ');
    await page.waitForFunction(() => document.querySelector('.ms-status')?.dataset.status === 'dirty');
    await drawn(drawnBio(), `${BIO} ZZ`, 'the page shows the change');
    // an empty part of the page: the keyboard is in the frame now
    await frame().locator('main').click({ position: { x: 20, y: 450 } });
    await page.waitForFunction(() => document.activeElement?.classList.contains('msp-frame'));
    assert.equal(await frameHasFocus(), true);
  }

  test('⌘Z after a click on the page takes the change back; ⇧⌘Z and Ctrl+Y bring it back', async () => {
    await changedThenClickedPage();
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction((t) => document.querySelector('.msp-frame') && document.querySelector('.ms-pagepanel [data-path="bio"] textarea')?.value === t, BIO);
    await drawn(drawnBio(), BIO, 'the page shows it taken back');
    assert.equal(await status(), 'saved');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.waitForFunction((t) => document.querySelector('.ms-pagepanel [data-path="bio"] textarea')?.value === t, `${BIO} ZZ`);
    assert.equal(await status(), 'dirty');
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction((t) => document.querySelector('.ms-pagepanel [data-path="bio"] textarea')?.value === t, BIO);
    await page.keyboard.press('Control+y');
    await page.waitForFunction((t) => document.querySelector('.ms-pagepanel [data-path="bio"] textarea')?.value === t, `${BIO} ZZ`);
    assert.equal(await frameHasFocus(), true, 'the keys did not pull the focus away from the page');
  });

  test('⌘K after a click on the page opens the search', async () => {
    await changedThenClickedPage();
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('dialog.ms-pal[open]').waitFor();
    await page.keyboard.press('Escape');
  });

  test('typing on the page itself keeps the browser’s own undo: the panel’s change stays (no double undo)', async () => {
    await changedThenClickedPage();
    const h1 = frame().locator('[data-ms-field="name"]');
    await h1.click();
    assert.equal(await h1.getAttribute('contenteditable'), 'plaintext-only');
    await page.keyboard.type('QQ');
    assert.match((await h1.textContent()).trim(), /QQ/);
    await page.keyboard.press('ControlOrMeta+z');
    await drawn(h1, 'Ann Example', 'the browser took the typing back');
    await drawn(drawnBio(), `${BIO} ZZ`, 'the bio change was not undone with the typing');
    assert.equal(await bio().inputValue(), `${BIO} ZZ`);
    assert.equal(await status(), 'dirty');
  });
});
