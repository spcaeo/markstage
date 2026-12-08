// Editor-only pages (docs/SETTINGS-PAGE.md "A page only the editor needs"): the pages `editorOnly` names, and the settings
// page when `settings.editorOnly` is on, are built for `astro dev` and the preview but are not in a production build:
// not in the output folder, the sitemap, the Markdown copies, llms.txt or the OKF bundle. Real Astro builds of
// test/fixtures/editor-only-site, and its dev server.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dev } from 'astro';
import { ConfigError, normalizeConfig } from '../src/config.mjs';
import { removeEditorOnly } from '../src/head/editor-only.mjs';
import { buildSite } from './build-site.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/editor-only-site');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-editor-only-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const live = path.join(tmp, 'live');
const kept = path.join(tmp, 'kept');
const has = (dir, rel) => fs.existsSync(path.join(dir, rel));
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const EDITOR_ONLY = ['site-settings', 'article-settings', 'tools/one', 'tools/two'];
const saved = { keep: process.env.MARKSTAGE_KEEP_EDITOR_PAGES, preview: process.env.MARKSTAGE_PREVIEW, editor: process.env.MARKSTAGE_EDITOR };

before(async () => {
  delete process.env.MARKSTAGE_KEEP_EDITOR_PAGES;
  await buildSite({ root, outDir: live, logLevel: 'error', cacheDir: path.join(tmp, 'cache-live') });
  process.env.MARKSTAGE_KEEP_EDITOR_PAGES = '1';
  try {
    await buildSite({ root, outDir: kept, logLevel: 'error', cacheDir: path.join(tmp, 'cache-kept') });
  } finally {
    delete process.env.MARKSTAGE_KEEP_EDITOR_PAGES;
  }
}, { timeout: 240_000 });
after(() => {
  for (const [k, v] of [['MARKSTAGE_KEEP_EDITOR_PAGES', saved.keep], ['MARKSTAGE_PREVIEW', saved.preview], ['MARKSTAGE_EDITOR', saved.editor]]) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

test('a production build has the pages visitors need and none of the editor-only ones, and no empty folders', () => {
  assert.ok(has(live, 'index.html'));
  assert.ok(has(live, 'about/index.html'));
  for (const p of EDITOR_ONLY) assert.ok(!has(live, `${p}/index.html`), `${p} is not built`);
  assert.ok(!has(live, 'site-settings'), 'the settings page’s folder is gone');
  assert.ok(!has(live, 'tools'), 'a prefix takes the whole folder');
});

test('the head kit never sees them: no Markdown copy, OKF file, llms line or sitemap address', () => {
  for (const f of ['index.md', 'about.md', 'okf/about.md', 'llms.txt', 'llms-full.txt', 'sitemap.xml']) assert.ok(has(live, f), f);
  for (const f of ['llms.txt', 'llms-full.txt', 'sitemap.xml', 'okf/index.md']) assert.doesNotMatch(read(live, f), /site-settings|article-settings|\/tools\/|Site settings|Tool one|Tool two/, f);
  for (const f of ['site-settings.md', 'article-settings.md', 'tools/one.md', 'okf/site-settings.md']) assert.ok(!has(live, f), f);
});

test('MARKSTAGE_KEEP_EDITOR_PAGES=1 keeps them all (a build the editor shows the whole site from)', () => {
  for (const p of EDITOR_ONLY) assert.ok(has(kept, `${p}/index.html`), p);
  assert.match(read(kept, 'site-settings/index.html'), /Free shipping/);
});

test('astro dev, and the preview (MARKSTAGE_PREVIEW=1), still serve them', async () => {
  for (const preview of [false, true]) {
    delete process.env.MARKSTAGE_EDITOR;
    if (preview) process.env.MARKSTAGE_PREVIEW = '1';
    else delete process.env.MARKSTAGE_PREVIEW;
    const port = await new Promise((resolve) => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const { port: free } = s.address();
        s.close(() => resolve(free));
      });
    });
    const server = await dev({ root, logLevel: 'error', server: { port, host: '127.0.0.1' }, cacheDir: path.join(tmp, `cache-dev-${preview}`) });
    try {
      for (const p of ['/site-settings/', '/article-settings/', '/tools/one/', '/about/']) {
        const res = await fetch(`http://127.0.0.1:${port}${p}`);
        assert.equal(res.status, 200, `${p} (preview: ${preview})`);
        assert.match(await res.text(), /<h1\b/);
      }
    } finally {
      await server.stop();
    }
  }
}, { timeout: 120_000 });

test('removeEditorOnly: exact pages, a prefix, any way a page is written, folders it empties; the 404 page and other files stay', async () => {
  const dir = path.join(tmp, 'unit');
  for (const f of ['index.html', '404.html', 'a/index.html', 'a/b/index.html', 'a/b/pic.png', 'c.html', 'd/index.html', 'd/e/index.html', 'keep/index.html']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), 'x');
  }
  const gone = await removeEditorOnly(dir, ['/a/b', '/c/', '/d/*', '/404/']);
  assert.deepEqual(gone, ['/a/b/', '/c/', '/d/', '/d/e/']);
  assert.ok(has(dir, 'a/index.html') && has(dir, 'index.html') && has(dir, '404.html') && has(dir, 'keep/index.html'));
  assert.ok(has(dir, 'a/b/pic.png'), 'a file beside the page stays, and so does its folder');
  assert.ok(!has(dir, 'd') && !has(dir, 'c.html'));
  assert.deepEqual(await removeEditorOnly(dir, []), []);
});

test('the setting is checked when the site starts, in plain words', () => {
  const base = { siteName: 'E', siteUrl: 'https://example.com', collections: [{ id: 'settings', format: 'json', dir: 'src/content/settings' }] };
  const settings = (extra) => ({ collection: 'settings', entry: 'site', parts: ['header'], ...extra });
  const norm = (o) => normalizeConfig({ ...base, ...o }, '/tmp/site');
  assert.deepEqual(norm({}).editorOnly, []);
  assert.deepEqual(norm({ editorOnly: ['/a/', '/b/*'] }).editorOnly, ['/a/', '/b/*']);
  assert.deepEqual(norm({ settings: settings({ page: '/site-settings/', editorOnly: true }), editorOnly: ['/x/', '/site-settings/'] }).editorOnly, ['/x/', '/site-settings/'], 'named twice, kept once');
  assert.deepEqual(norm({ settings: settings({ page: '/site-settings/' }) }).editorOnly, [], 'the settings page is built unless it says otherwise');
  const refused = (o, re) => assert.throws(() => norm(o), (e) => e instanceof ConfigError && re.test(e.message), JSON.stringify(o));
  refused({ editorOnly: '/a/' }, /editorOnly must be a list/);
  for (const p of ['a/', '//evil/', 'https://x.example/', '/a/../b', '/a b/', '/a*', 5, '/a?x=1']) refused({ editorOnly: [p] }, /editorOnly\[0\] must be a path/);
  refused({ editorOnly: ['/'] }, /home page cannot be editor-only/);
  refused({ editorOnly: ['/*'] }, /home page cannot be editor-only/);
  refused({ editorOnly: ['/index.html'] }, /home page cannot be editor-only/);
  refused({ settings: settings({ editorOnly: 'yes' }) }, /settings\.editorOnly must be true or false/);
  refused({ settings: settings({ editorOnly: true }) }, /the settings page is the home page/);
  refused({ settings: settings({ page: '/', editorOnly: true }) }, /the settings page is the home page/);
});
