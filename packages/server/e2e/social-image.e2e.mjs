// The social card's picture has the cover image's picker (public issue 36), in a real browser at 1440 against a real
// server: in an article's Post settings and in a page's Search and sharing panel the card image is the one picker
// every image field has (Upload, Choose from library, then Replace, Crop and Remove), with the address box kept below
// it as "Or an image URL". An upload or a chosen image is the field's value and the card preview shows it; an address
// typed in the box shows in the picker too; the open chooser has its address (lib=<key>) in an article, as the cover
// image's has, and a reload brings it back; a role that may not change the key gets the picker greyed out. Saving
// writes only that key. Light and dark. The test people are made up here, with generated passwords; the browser
// opened here is closed in `after`.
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
import { clientConfig, normalizeConfig } from '@markstage/core/site-config';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { addUser, client, fakeCodec, makeFixture, makePng } from '../test/helpers.mjs';
import { buildEditor } from './build-editor.mjs';
import { LIBRARY_PORTS, SHOTS, pw, skip, blank } from './support.mjs';

const [PORT, PREVIEW_PORT] = LIBRARY_PORTS;
const DEV_PORTS = [LIBRARY_PORTS[2], LIBRARY_PORTS.at(-1)];
const BASE = `http://127.0.0.1:${PORT}`;
const SITE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../core/test/fixtures/site');

const SEO = { type: 'seo', title: 'seo.title', description: 'seo.description' };
const SOCIAL = { type: 'social', title: 'seo.ogTitle', description: 'seo.ogDescription', image: 'seo.ogImage' };
const SITE = {
  siteName: 'Test site',
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/', settings: [{ type: 'textarea', key: 'excerpt', label: 'Excerpt' }, { type: 'image', key: 'cover', label: 'Cover image' }, SEO, SOCIAL] },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', url: '{uri}', settings: [SEO, SOCIAL] },
  ],
};
const COVER_ONLY = {
  id: 'cover-only',
  name: 'Title only',
  base: 'contributor',
  rules: [{ id: 'title-only', name: 'Edits the title of posts', action: ['entry.edit'], collections: ['posts'], fields: ['title'], effect: 'allow' }],
};

// stands in for `astro dev`: a page's sections, each heading marked as the astro integration marks it
const FAKE_DEV = `import fs from 'node:fs';
import http from 'node:http';
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  for (const f of fs.readdirSync('src/content/pages')) {
    const d = JSON.parse(fs.readFileSync('src/content/pages/' + f, 'utf8'));
    if (d.uri !== url) continue;
    const body = (d.sections ?? []).map((s, i) => '<section data-ms-section="' + i + '" style="min-height:160px;padding:32px 64px"><h2 data-ms-field="sections.' + i + '.value.heading" data-ms-kind="text" style="margin:0">' + esc(s.value?.heading ?? s.discriminant) + '</h2></section>');
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><html><head><title>' + esc(d.title) + '</title></head><body style="margin:0;font:17px system-ui">' + body.join('') + '</body></html>');
  }
  res.writeHead(404).end('not found');
}).listen(Number(process.argv[2]), '127.0.0.1');
`;

describe('the social card image has the cover image’s picker', { skip, timeout: 300_000 }, () => {
  let fx, app, browser, ctx, page, owner, tess;
  const pass = () => `t-${crypto.randomBytes(12).toString('base64url')}`;
  const post = () => fs.readFileSync(path.join(fx.site, 'src/content/blog/hello-world.md'), 'utf8');
  const aboutFile = () => path.join(fx.site, 'src/content/pages/about-us.json');
  const social = () => page.locator('[data-setting="social"], [data-setting="seo.ogTitle"]').first();
  const picker = () => social().locator('.ms-imgpick');
  const addressBox = () => social().getByLabel('Or an image URL');
  const params = () => Object.fromEntries(new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? ''));
  const shot = async (name) => {
    if (!SHOTS) return;
    for (const s of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: s });
      await page.waitForTimeout(250);
      await social().scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, `social-image-${name}-${s}.png`) });
    }
    await page.emulateMedia({ colorScheme: 'light' });
  };
  async function signIn(who, to) {
    await ctx.clearCookies();
    await blank(page);
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent(to)}`);
    await page.getByLabel('Email').fill(who.email);
    await page.getByLabel('Password', { exact: true }).fill(who.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.hash.startsWith(to.split('?')[0]));
  }
  /** Presses Upload on the card's picker and answers the file chooser with a small picture. */
  async function upload(name) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), picker().getByRole('button', { name: /^(Upload|Replace)$/ }).click()]);
    await chooser.setFiles({ name, mimeType: 'image/png', buffer: makePng() });
  }

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), `export default ${JSON.stringify(SITE, null, 2)};\n`);
    fs.copyFileSync(path.join(SITE_DIR, 'about-us.json'), aboutFile());
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'A page with a card');
    const full = clientConfig(normalizeConfig(SITE, fx.site));
    const editorDir = await buildEditor(path.join(fx.run, 'editor'), { api: '/markstage/api/', siteName: 'Test site', siteUrl: 'https://www.example.com', collections: full.collections, compat: null, canvas: { articleClass: '', bodyClass: '' } });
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
    tess = await addUser(app, { email: 'tess@example.test', name: 'Tess Titles', role: 'contributor', password: pass() });
    const c = client(BASE);
    await c.login(owner.email, owner.password);
    assert.equal((await c.post('/roles', COVER_ONLY)).status, 201);
    assert.equal((await c.patch(`/users/${tess.id}`, { customRole: 'cover-only' })).status, 200);
    browser = await pw.chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light' });
    page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
  });
  after(async () => {
    await ctx?.close();
    await browser?.close();
    await app?.close();
  });

  test('an article: the card image is the picker, the address box is below it', async () => {
    await signIn(owner, '#/e/posts/hello-world?s=1');
    await social().waitFor();
    await picker().waitFor();
    assert.equal(await picker().locator('.ms-field__label').first().textContent(), 'Card image');
    assert.equal(await picker().getByRole('button', { name: 'Upload' }).count(), 1);
    assert.equal(await picker().getByRole('button', { name: 'Choose from library' }).count(), 1);
    assert.equal(await picker().getByRole('button', { name: 'Remove' }).isHidden(), true, 'nothing to remove yet');
    assert.match(await picker().locator('.ms-imgpick__none').textContent(), /^No image\. The cover image is used\.$/);
    // the address box comes after the picker, in the same group
    assert.equal(await addressBox().count(), 1);
    assert.equal(await social().locator('.ms-imgpick, .ms-field:has(input[id])').evaluateAll((els) => els.map((e) => e.classList.contains('ms-imgpick'))).then((a) => a.indexOf(true) < a.lastIndexOf(false)), true, 'the picker, then the box');
    await shot('article-empty');
  });

  test('an upload is the value: the preview shows it, Replace, Crop and Remove appear, ⌘S writes only that key', async () => {
    const before = post();
    await upload('card.png');
    await picker().getByRole('button', { name: 'Replace' }).waitFor();
    await picker().locator('img').waitFor({ state: 'attached' });
    const value = await addressBox().inputValue();
    assert.match(value, /card.*\.png$/, 'the box holds what the picker chose');
    assert.match(await picker().locator('img').getAttribute('src'), /card.*\.png$/, 'the picker shows it');
    assert.match(await social().locator('.ms-card__image img').getAttribute('src'), /card.*\.png$/, 'the card preview shows it');
    for (const name of ['Crop', 'Remove']) assert.equal(await picker().getByRole('button', { name }).isVisible(), true, name);
    await page.locator('.ms-status[data-status="dirty"]').waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('.ms-status[data-status="saved"]').waitFor();
    const now = post();
    assert.match(now, new RegExp(`ogImage: .*${value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`));
    assert.equal(now.replace(/^\s*ogImage:.*\n/m, '').replace(/^seo:\n(?=---)/m, ''), before.replace(/^seo:\n(?=---)/m, ''), 'nothing else changed (the key was the only line added)');
    await shot('article-uploaded');
  });

  test('Choose from library: the open chooser has its address; choosing closes it; a reload brings it back; Cancel puts the value back as it was', async () => {
    const was = await addressBox().inputValue();
    await picker().getByRole('button', { name: 'Choose from library' }).click();
    await page.locator('dialog.ms-lib[open]').waitFor();
    await page.waitForURL((u) => decodeURIComponent(u.hash).includes('lib=seo.ogImage'));
    assert.equal(params().s, '1');
    await page.reload();
    await page.locator('dialog.ms-lib[open]').waitFor();
    assert.equal(params().lib, 'seo.ogImage', 'still in the address after a reload');
    await page.locator('dialog.ms-lib .ms-lib__tile').first().click();
    await page.locator('dialog.ms-lib').getByRole('button', { name: 'Use this image' }).click();
    await page.locator('dialog.ms-lib').waitFor({ state: 'detached' });
    await page.waitForFunction(() => !location.hash.includes('lib='));
    assert.equal(await addressBox().inputValue(), was, 'the same picture chosen again');
    await picker().getByRole('button', { name: 'Choose from library' }).click();
    await page.locator('dialog.ms-lib[open]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog.ms-lib').waitFor({ state: 'detached' });
    await page.waitForFunction(() => !location.hash.includes('lib='));
    assert.equal(await addressBox().inputValue(), was);
  });

  test('an address typed in the box shows in the picker and the card; Remove empties both', async () => {
    await addressBox().fill('https://example.com/card.jpg');
    assert.equal(await picker().locator('img').getAttribute('src'), 'https://example.com/card.jpg');
    assert.equal(await social().locator('.ms-card__image img').getAttribute('src'), 'https://example.com/card.jpg');
    await picker().getByRole('button', { name: 'Remove' }).click();
    assert.equal(await addressBox().inputValue(), '');
    assert.equal(await picker().getByRole('button', { name: 'Upload' }).count(), 1, 'back to Upload');
    assert.equal(await social().locator('.ms-card__image img').count(), 0);
    await page.keyboard.press('ControlOrMeta+z');
  });

  test('a role that may not change the key: the picker is greyed out, the box is read-only', async () => {
    await signIn(tess, '#/e/posts/hello-world?s=1');
    await social().waitFor();
    assert.match(await picker().getAttribute('class'), /\bis-locked\b/);
    for (const name of [/^(Upload|Replace)$/, 'Choose from library', 'Remove']) assert.equal(await picker().getByRole('button', { name }).isDisabled(), true, String(name));
    assert.equal(await addressBox().evaluate((i) => i.readOnly), true);
    // no way in by the address either: the chooser does not open
    await page.goto(`${BASE}/markstage/#/e/posts/hello-world?s=1&lib=seo.ogImage`);
    await social().waitFor();
    await page.waitForTimeout(500);
    assert.equal(await page.locator('dialog.ms-lib[open]').count(), 0);
    await shot('article-locked');
  });

  test('a page: Search and sharing has the same picker; an upload is one change, ⌘Z takes it back, ⌘S writes the key', async () => {
    await signIn(owner, '#/p/pages/about-us');
    await page.frameLocator('.msp-frame').locator('[data-ms-section="0"] h2').waitFor();
    await page.getByRole('button', { name: 'Search and sharing' }).click();
    await picker().waitFor();
    assert.equal(await picker().getByRole('button', { name: 'Choose from library' }).count(), 1);
    assert.equal(await addressBox().count(), 1);
    const was = JSON.parse(fs.readFileSync(aboutFile(), 'utf8'));
    assert.equal(await addressBox().inputValue(), was.seo.ogImage);
    await upload('page-card.png');
    await page.waitForFunction(() => /page-card/.test(document.querySelector('.ms-pagepanel [data-setting="social"] input[id]:last-of-type')?.value ?? '') || [...document.querySelectorAll('.ms-pagepanel [data-setting="social"] input')].some((i) => /page-card.*\.png$/.test(i.value)));
    const value = await addressBox().inputValue();
    assert.match(value, /page-card.*\.png$/);
    assert.match(await social().locator('.ms-card__image img').getAttribute('src'), /page-card/);
    await page.locator('.ms-status[data-status="dirty"]').waitFor();
    await page.locator('.msp-outline').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await addressBox().inputValue(), was.seo.ogImage, 'one undo step');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    assert.equal(await addressBox().inputValue(), value);
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('.ms-status[data-status="saved"]').waitFor();
    const now = JSON.parse(fs.readFileSync(aboutFile(), 'utf8'));
    assert.equal(now.seo.ogImage, value);
    assert.deepEqual({ ...now, seo: { ...now.seo, ogImage: null }, modified: null }, { ...was, seo: { ...was.seo, ogImage: null }, modified: null }, 'nothing else changed');
    await shot('page');
  });
});
