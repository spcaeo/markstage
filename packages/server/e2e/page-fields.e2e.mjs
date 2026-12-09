// The fields of a JSON entry (core site-config.mjs pageFieldOf, docs/CONFIG.md "Fields of a JSON entry"), in a real browser at
// 1440 against a real server whose preview draws an author page with the author's name, bio and photo marked on the
// page (data-ms-field="name", the binders' top-level paths): the entry opens in the pages editor; the collection's
// declared fields are in its Details panel (ps=details in the URL); a name typed on the page changes the canvas, Save
// writes that one line of the file in one commit, the page drawn again from the file shows it and the Authors screen
// shows it too; a click on the photo opens its field in Details, a picture uploaded there is saved as that one change
// and the page shows it; a role that may not edit the entry cannot type on the page or in the panel.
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
import { addUser, fakeCodec, makeFixture, makePng } from '../test/helpers.mjs';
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
// a bio longer than the 500 characters of a search description; a plain-text bio with a word that looks like a tag
const LONG = `${'L'.repeat(690)} end.`;
const BOB = `${JSON.stringify({ id: 'bob', name: 'Bob Long', bio: LONG, avatar: '2024/b.png' }, null, 2)}\n`;
const CAT_BIO = 'Use the <b> tag for bold & stay calm.';
const CAT = `${JSON.stringify({ id: 'cat', name: 'Cat Tags', bio: CAT_BIO, avatar: '2024/c.png' }, null, 2)}\n`;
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

describe('the fields of a JSON entry: an author’s name and photo edited on their page', { skip, timeout: 240_000 }, () => {
  let fx, app, browser, ctx, page, editor, writer;
  const pass = () => `t-${crypto.randomBytes(12).toString('base64url')}`;
  const file = () => path.join(fx.site, 'src/content/authors/ann.json');
  const onDisk = () => fs.readFileSync(file(), 'utf8');
  const lastDiff = () =>
    fx
      .git('show', '--format=', '--unified=0', 'HEAD')
      .split('\n')
      .filter((l) => /^[-+] /.test(l));
  const frame = () => page.frameLocator('.msp-frame');
  const status = (s) => page.locator(`.ms-status[data-status="${s}"]`);
  const params = () => Object.fromEntries(new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? ''));

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.mkdirSync(path.join(fx.site, 'src/content/authors'), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), `export default ${JSON.stringify(SITE, null, 2)};\n`);
    fs.writeFileSync(file(), ANN);
    fs.writeFileSync(path.join(fx.site, 'src/content/authors/bob.json'), BOB);
    fs.writeFileSync(path.join(fx.site, 'src/content/authors/cat.json'), CAT);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'An author');
    // the editor gets the collection's page settings and the authors as the integration gives them (core's clientConfig)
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
    // the site has its owner (without one the editor opens on the first-owner setup, not on sign-in)
    await addUser(app, { email: 'owner@example.test', name: 'Olive Owner', role: 'owner', password: pass() });
    editor = await addUser(app, { email: 'editor@example.test', name: 'Eddie Editor', role: 'editor', password: pass() });
    writer = await addUser(app, { email: 'ann@example.test', name: 'Ann Example', role: 'author', authorSlug: 'ann', password: pass() });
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

  async function open(who = editor, hash = '#/p/people/ann') {
    await ctx.clearCookies();
    await blank(page);
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent(hash)}`);
    await page.getByLabel('Email').fill(who.email);
    await page.getByLabel('Password', { exact: true }).fill(who.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.hash.startsWith(hash));
    await frame().locator('[data-ms-field="name"]').waitFor();
    await page.waitForFunction(() => document.querySelector('.msp-frame')?.contentWindow && document.querySelector('.ms-status')?.dataset.status !== 'loading');
  }
  async function save() {
    await status('dirty').waitFor();
    await page.locator('.msp-outline').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ControlOrMeta+s');
    await status('saved').waitFor();
  }

  test('the Details button opens the entry’s declared fields; the URL says so', async () => {
    await open();
    const button = page.getByRole('button', { name: 'Details' });
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    await button.click();
    await page.waitForURL((u) => decodeURIComponent(u.hash).includes('ps=details'));
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal((await page.locator('.ms-pagepanel .ms-panel__title').textContent()).trim(), 'Details');
    assert.equal(await page.locator('.ms-pagepanel [data-path="name"] input').inputValue(), 'Ann Example');
    assert.equal(await page.locator('.ms-pagepanel [data-path="bio"] textarea').inputValue(), 'Writes about data.');
    await page.locator('.ms-pagepanel [data-path="avatar"]').waitFor();
    assert.equal(await page.locator('.ms-pagepanel [data-path="email"]').count(), 0, 'only the declared fields');
  });

  test('a name typed on the page: the canvas changes, Save writes that one line, the page drawn from the file shows it', async () => {
    await open();
    const h1 = frame().locator('[data-ms-field="name"]');
    await h1.click();
    assert.equal(await h1.getAttribute('contenteditable'), 'plaintext-only');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Ann B. Example');
    assert.equal((await h1.textContent()).trim(), 'Ann B. Example', 'the canvas changes as it is typed');
    await page.waitForURL((u) => decodeURIComponent(u.hash).includes('ps=details') && decodeURIComponent(u.hash).includes('f=name'));
    // the panel follows (the page's messages arrive after its own text has changed)
    await page.waitForFunction(() => document.querySelector('.ms-pagepanel [data-path="name"] input')?.value === 'Ann B. Example');
    await save();
    assert.equal(onDisk(), ANN.replace('"Ann Example"', '"Ann B. Example"'));
    assert.deepEqual(lastDiff(), ['-  "name": "Ann Example",', '+  "name": "Ann B. Example",'], 'one line in one commit');
    // the page drawn again from the saved file (the site's own page) says what the canvas said
    await page.reload();
    await frame().locator('[data-ms-field="name"]').waitFor();
    assert.equal((await frame().locator('[data-ms-field="name"]').textContent()).trim(), 'Ann B. Example');
    assert.equal((await frame().locator('[data-ms-field="bio"]').textContent()).trim(), 'Writes about data.', 'the rest as it was');
  });

  test('the Authors screen reads the same file: the name saved on the page is there', async () => {
    await page.goto(`${BASE}/markstage/#/authors/ann`);
    await page.getByText('Ann B. Example').first().waitFor();
  });

  test('a page field that is not declared (the email) is not taken', async () => {
    await open();
    const before = onDisk();
    await frame().locator('[data-ms-field="email"]').click();
    await page.keyboard.type('xyz');
    await page.waitForTimeout(500);
    assert.equal(await status('dirty').count(), 0);
    assert.equal(onDisk(), before);
  });

  test('a click on the photo opens its field in Details; a picture uploaded there is saved as that one change; the page shows it', async () => {
    await open();
    await frame().locator('[data-ms-field="avatar"]').click();
    await page.waitForURL((u) => decodeURIComponent(u.hash).includes('ps=details') && decodeURIComponent(u.hash).includes('f=avatar'));
    assert.equal(params().ps, 'details');
    const photo = page.locator('.ms-pagepanel [data-path="avatar"]');
    await photo.waitFor();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), photo.getByRole('button', { name: 'Replace' }).click()]);
    await chooser.setFiles({ name: 'ann-new.png', mimeType: 'image/png', buffer: makePng() });
    await save();
    const diff = lastDiff();
    assert.equal(diff.length, 2, diff.join('\n'));
    assert.equal(diff[0], '-  "avatar": "2024/ann.png",');
    assert.match(diff[1], /^\+ {2}"avatar": "[^"]*ann-new[^"]*\.png",$/);
    const value = JSON.parse(onDisk()).avatar;
    // the page is drawn again once the site has the file: it shows the new picture
    await frame().locator(`[data-ms-field="avatar"][src="/media/${value}"]`).waitFor({ timeout: 30_000 });
  });

  const read = (id) => JSON.parse(fs.readFileSync(path.join(fx.site, `src/content/authors/${id}.json`), 'utf8'));

  test('a long bio in Details: its limit is the Authors screen’s, shown as a count; nothing is cut', async () => {
    await open(editor, '#/p/people/bob');
    await page.getByRole('button', { name: 'Details' }).click();
    const field = page.locator('.ms-pagepanel [data-path="bio"]');
    const ta = field.locator('textarea');
    await ta.waitFor();
    assert.equal(await ta.getAttribute('maxlength'), null, 'no cut-off at 500');
    assert.equal(await field.locator('.ms-count').textContent(), `${LONG.length} / 20000`);
    await ta.click();
    await ta.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.type(' More words');
    assert.equal(await ta.inputValue(), `${LONG} More words`);
    assert.equal(await field.locator('.ms-count').textContent(), `${LONG.length + 11} / 20000`);
    await save();
    assert.equal(read('bob').bio, `${LONG} More words`);
  });

  test('a plain-text field whose words look like a tag: the canvas shows them as text, as the page does', async () => {
    await open(editor, '#/p/people/cat');
    const p = frame().locator('[data-ms-field="bio"]');
    assert.equal((await p.textContent()).trim(), CAT_BIO);
    await p.click();
    await page.waitForFunction(() => document.querySelector('.ms-status')?.dataset.status !== 'loading');
    assert.equal((await p.textContent()).trim(), CAT_BIO, 'while typed on: the same words');
    assert.equal(await p.locator('b').count(), 0, 'no bold word');
    await p.evaluate((el) => {
      const r = el.ownerDocument.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      const s = el.ownerDocument.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    });
    await page.keyboard.type('!');
    await save();
    assert.equal(read('cat').bio, `${CAT_BIO}!`);
  });

  test('forged page messages: a text field the page calls rich, or a field not declared, is not taken', async () => {
    await open();
    const before = onDisk();
    const f = page.frames().find((x) => x.url().includes('/author/ann/'));
    await f.evaluate(() => {
      parent.postMessage({ markstage: 'page:ready', path: '/author/ann/', fields: [{ path: 'email', kind: 'text' }, { path: 'name', kind: 'rich' }, { path: 'avatar', kind: 'text' }, { path: 'draft', kind: 'text' }], sections: [] }, '*');
    });
    await page.waitForTimeout(300);
    await f.evaluate(() => {
      for (const p of ['email', 'avatar', 'draft']) parent.postMessage({ markstage: 'page:edit', path: p, value: 'forged' }, '*');
      parent.postMessage({ markstage: 'page:edit', path: 'name', value: 'Ann <img src=x onerror=alert(1)>' }, '*');
    });
    await page.waitForTimeout(500);
    assert.equal(await status('dirty').count(), 0, 'nothing taken');
    assert.equal(onDisk(), before);
  });

  test('a role that may not edit the entry: the page’s fields are not typed on, the panel’s are greyed', async () => {
    await open(writer);
    const before = onDisk();
    const h1 = frame().locator('[data-ms-field="name"]');
    await h1.click();
    assert.notEqual(await h1.getAttribute('contenteditable'), 'plaintext-only');
    await page.keyboard.type('xyz');
    await page.waitForURL((u) => decodeURIComponent(u.hash).includes('ps=details'));
    const input = page.locator('.ms-pagepanel [data-path="name"] input');
    assert.equal(await input.isEditable(), false, 'greyed: read only');
    assert.equal(await status('dirty').count(), 0);
    assert.equal(onDisk(), before);
  });
});
