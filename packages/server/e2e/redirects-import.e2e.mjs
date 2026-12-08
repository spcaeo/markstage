// Moved addresses (#/redirects) with the built-in store: Import in a real browser, against a real server on 127.0.0.1. A CSV
// from Rank Math or Redirection is chosen, checked (nothing is written, the counts and each left-out row are read), then
// imported as one commit in src/site/redirects.json; the list shows the new rows; an address the site already redirects
// keeps its place unless "Change" is ticked. The browser opened here is closed in `after`.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { loadCore } from '../src/content/converter.mjs';
import { addUser, fakeCodec, makeFixture } from '../test/helpers.mjs';
import { buildEditor } from './build-editor.mjs';
import { HEAD_UI_PORT as PORT, SHOTS, pw, skip } from './support.mjs';

const BASE = `http://127.0.0.1:${PORT}`;
const FILE = 'src/site/redirects.json';
const pass = () => `t-${crypto.randomBytes(12).toString('base64url')}`;
const CSV = ['source,target,regex,code,type,hits,title,status', '/old-a/,/new-a/,0,301,url,5,,enabled', '/old-b/,/new-b/,0,302,url,0,,enabled', '/blog/(.*),/news/$1,1,301,url,0,,enabled', '/gone/,,0,410,url,0,,enabled', '/already/,/elsewhere/,0,301,url,0,,enabled'].join('\n');

describe('Moved addresses: Import', { skip }, () => {
  let fx, app, browser, ctx, page, owner;
  const rows = () => JSON.parse(fs.readFileSync(path.join(fx.site, FILE), 'utf8')).redirects;
  const shot = async (name) => {
    if (!SHOTS) return;
    for (const s of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: s });
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(SHOTS, `redirects-import-${name}-${s}.png`) });
    }
    await page.emulateMedia({ colorScheme: 'light' });
  };

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), `export default {\n  siteUrl: 'https://www.example.com',\n  redirects: true,\n  collections: [{ id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' }],\n};\n`);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Built-in redirects');
    const editorDir = await buildEditor(path.join(fx.run, 'editor'), {
      api: '/markstage/api/',
      siteName: 'Example Co',
      siteUrl: 'https://www.example.com',
      redirects: true,
      collections: [{ id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasUrl: true, titleKey: 'title' }],
      compat: null,
      canvas: { articleClass: '', bodyClass: '' },
    });
    const config = loadConfig({ env: { MARKSTAGE_DATA_DIR: fx.data, NODE_ENV: 'test' }, overrides: { port: PORT, editorDir, collections: [] } });
    app = await createMarkstage(config, { core: await loadCore(), codec: fakeCodec });
    await app.listen(PORT, '127.0.0.1');
    app.backup.stop();
    owner = await addUser(app, { email: 'olive@example.test', name: 'Olive Owner', role: 'owner', password: pass() });
    browser = await pw.chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1380, height: 1100 }, colorScheme: 'light' });
    page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent('#/redirects')}`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.hash.startsWith('#/redirects'));
  });
  after(async () => {
    await browser?.close();
    await app?.jobs.idle();
    await app?.close();
  });

  test('a redirect added by hand is in the store; Import is offered; the drawer is in the URL', async () => {
    await page.getByRole('button', { name: 'Add a redirect' }).click();
    await page.getByLabel('Old address').fill('/already/');
    await page.getByLabel('Goes to').fill('/blog/hello-world/');
    await page.getByRole('button', { name: 'Add the redirect' }).click();
    await page.getByText(/now goes to \/blog\/hello-world\//).waitFor();
    await app.jobs.idle();
    assert.deepEqual(rows(), [{ from: '/already/', to: '/blog/hello-world/' }]);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.waitForURL((u) => decodeURIComponent(u.hash).includes('action=import'));
    await page.getByRole('heading', { name: 'Import redirects', level: 2 }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Check the file' }).isDisabled(), true, 'nothing chosen yet');
  });

  test('Check the file reads the CSV, writes nothing, and names every row it leaves out', async () => {
    const was = fx.git('rev-parse', 'HEAD').trim();
    await page.setInputFiles('#ms-redir-file', { name: 'redirection.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
    await page.getByRole('button', { name: 'Check the file' }).click();
    await page.getByText('2 redirects would be added, 0 already there, 1 kept as they were, 2 left out.').waitFor();
    await page.getByText('Left out (2)').click();
    const text = await page.locator('.ms-adm-importlist').first().innerText();
    assert.match(text, /\/blog\/\(\.\*\)\s*\(row 4\) It is a pattern/);
    assert.match(text, /\/gone\/\s*\(row 5\) It is a 410 \(gone\)/);
    await page.getByText('Kept as they were (1)').click();
    assert.match(await page.locator('.ms-adm-importlist').nth(1).innerText(), /\/already\/ The site sends it to \/blog\/hello-world\/; the file says \/elsewhere\//);
    assert.equal(fx.git('rev-parse', 'HEAD').trim(), was, 'nothing was committed');
    assert.equal(rows().length, 1);
    assert.equal(await page.getByRole('button', { name: 'Import 2 redirects' }).isEnabled(), true);
    await shot('checked');
  });

  test('Import adds them as one commit by the person, the list shows them, and the drawer closes', async () => {
    const count = Number(fx.git('rev-list', '--count', 'HEAD').trim());
    await page.getByRole('button', { name: 'Import 2 redirects' }).click();
    await page.getByText(/2 redirects added, 0 already there, 1 kept as they were, 2 left out\./).waitFor();
    await app.jobs.idle();
    assert.equal(Number(fx.git('rev-list', '--count', 'HEAD').trim()), count + 1);
    assert.match(fx.git('log', '-1', '--format=%an|%s', '--', FILE).trim(), /^Olive Owner\|Redirects: import 2 from a file$/);
    assert.deepEqual(rows().map((r) => r.from), ['/already/', '/old-a/', '/old-b/']);
    assert.equal(rows().find((r) => r.from === '/old-b/').status, 302);
    assert.equal(rows().find((r) => r.from === '/already/').to, '/blog/hello-world/', 'kept');
    await page.getByRole('heading', { name: 'Import redirects', level: 2 }).waitFor({ state: 'detached' });
    assert.equal(await page.locator('.ms-adm-table tbody tr').count(), 3);
    await shot('done');
  });

  test('Change: the file’s new address is used for an address the site already redirects; a file that is not a list is refused in words', async () => {
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.setInputFiles('#ms-redir-file', { name: 'redirection.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
    await page.getByLabel(/Change: also use the file/).check();
    await page.getByRole('button', { name: 'Check the file' }).click();
    await page.getByText('0 redirects would be added, 1 changed to a new address, 2 already there, 2 left out.').waitFor();
    await page.getByRole('button', { name: 'Import 1 redirect' }).click();
    await page.getByText(/0 redirects added, 1 changed to a new address/).waitFor();
    await app.jobs.idle();
    assert.equal(rows().find((r) => r.from === '/already/').to, '/elsewhere/');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.setInputFiles('#ms-redir-file', { name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('name,age\nx,1') });
    await page.getByRole('button', { name: 'Check the file' }).click();
    await page.getByText(/names no old-address column/).waitFor();
    await shot('refused');
  });
});
