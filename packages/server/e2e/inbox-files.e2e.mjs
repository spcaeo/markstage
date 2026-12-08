// A file a visitor attached, in the Inbox in a real browser (inbox/item.ts): the drawer lists the file as a download
// with the plain warning, the download is the same bytes under the cleaned name, and a message with no file shows
// none. And, with the same server, an SVG uploaded on the Images & files screen (admin/media.ts) is cleaned and says what
// was removed. A real server on 127.0.0.1; test users are made up here. The browser opened here is closed in `after`.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { addUser, fakeCodec, makeFixture } from '../test/helpers.mjs';
import { SITE } from '../test/forms-support.mjs';
import { SAMPLES, siteMultipart } from '../test/forms-files-support.mjs';
import { buildEditor } from './build-editor.mjs';
import { INBOX_ODOO_PORTS, pw, skip } from './support.mjs';

// the files are run one after the other, so this one may take the Inbox-Odoo file's port
const PORT = INBOX_ODOO_PORTS[0];
const BASE = `http://127.0.0.1:${PORT}`;
const CONFIG = `export default {
  siteName: 'Example Co',
  siteUrl: 'https://${SITE}',
  collections: [{ id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' }],
  forms: { contact: { label: 'Contact', fields: { name: { required: true }, email: { type: 'email', required: true }, brief: { label: 'Project brief', type: 'file', accept: ['pdf'] } }, perDay: 50, message: 'Stored' } },
};
`;

describe('a file in the Inbox, in a browser', { skip }, () => {
  let fx, app, browser, ctx, page, owner;
  const pdf = SAMPLES.pdf();
  const ids = {};
  const pass = () => `t-${crypto.randomBytes(12).toString('base64url')}`;
  let n = 0;
  async function message(name, files) {
    const r = await siteMultipart(PORT, '/markstage/forms/contact', { fields: { name, email: `${name.toLowerCase()}@client.example` }, files, headers: { 'X-Forwarded-For': `203.0.113.${++n}` } });
    assert.equal(r.status, 200, r.text);
    return app.db.prepare('SELECT id FROM form_messages ORDER BY rowid DESC LIMIT 1').get().id;
  }

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), CONFIG);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'A form with a file');
    const editorDir = await buildEditor(path.join(fx.run, 'editor'), { api: '/markstage/api/', siteName: 'Example Co', collections: [], compat: null, canvas: { articleClass: '', bodyClass: '' } });
    const config = loadConfig({ env: { MARKSTAGE_DATA_DIR: fx.data, NODE_ENV: 'test' }, overrides: { port: PORT, editorDir, collections: [], siteHosts: [SITE], trustProxy: true } });
    app = await createMarkstage(config, { codec: fakeCodec });
    await app.listen(PORT, '127.0.0.1');
    app.backup.stop();
    owner = await addUser(app, { email: 'owner@example.test', name: 'Olive Owner', role: 'owner', password: pass() });
    ids.with = await message('Ann', [{ field: 'brief', filename: 'Q4 brief (final).pdf', data: pdf, type: 'application/pdf' }]);
    ids.without = await message('Bea', []);
    browser = await pw.chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', acceptDownloads: true });
    page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent(`#/inbox?open=${ids.with}`)}`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.hash.startsWith('#/inbox'));
  });
  after(async () => {
    await browser?.close();
    await app?.close();
  });

  test('the drawer: the file as a download with the warning; the download is the same bytes, named by what the file really is', async () => {
    const dl = page.getByRole('link', { name: 'Download Q4 brief (final).pdf' });
    await dl.waitFor();
    assert.match(await page.locator('.ms-inbox__files').textContent(), /Not scanned for viruses/);
    // the field's own words are there too, with the shared copy icon
    assert.ok((await page.locator('body').textContent()).includes(`Q4 brief (final).pdf (PDF, ${pdf.length} B)`));
    const [download] = await Promise.all([page.waitForEvent('download'), dl.click()]);
    assert.equal(download.suggestedFilename(), 'Q4 brief (final).pdf');
    assert.ok(fs.readFileSync(await download.path()).equals(pdf));
  });

  test('a message with no file shows no files row', async () => {
    await page.goto(`${BASE}/markstage/#/inbox?open=${ids.without}`);
    await page.getByText('Bea', { exact: false }).first().waitFor();
    await page.waitForFunction(() => document.body.textContent.includes('Reference'));
    assert.equal(await page.locator('.ms-inbox__files').count(), 0);
  });

  test('an SVG uploaded on Images & files: cleaned, and the screen says what was removed', async () => {
    await page.goto(`${BASE}/markstage/#/media`);
    const svg = path.join(fx.run, 'mark.svg');
    fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><path d="M0 0h10v10z"/></svg>');
    await page.locator('.ms-adm input[type=file]').first().setInputFiles(svg);
    await page.getByText('Removed from the SVG: a script; event handlers (onclick, onload, …).').waitFor();
    const row = app.db.prepare("SELECT path, type FROM media WHERE filename = 'mark.svg'").get();
    assert.equal(row.type, 'image/svg+xml');
    assert.equal(fs.readFileSync(path.join(fx.site, row.path), 'utf8'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>');
  });
});
