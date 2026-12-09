// The built-in list and prose sections in the pages editor (docs/SECTIONS.md), in a real browser at 1440 against a real
// server: a list section's filters are dropdowns of what the content really has (its collections, authors and tags,
// "Any" first), and the choice picked is saved; a prose section kept as Markdown is typed on the page itself, and the
// save writes Markdown back, the blocks nobody touched byte for byte as they were. The stand-in dev server draws the
// Markdown with Markstage's own reader, as Prose.astro does. The browser opened here is closed in `after`.
//
//   npm run test:e2e -w packages/server        (part of `npm test`; e2e/run.mjs)
//
// Ports: the Library's (support.mjs LIBRARY_PORTS), as the other pages tests reuse them: the files run one at a time.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { addUser, fakeCodec, makeFixture } from '../test/helpers.mjs';
import { buildEditor } from './build-editor.mjs';
import { LIBRARY_PORTS, pw, skip, blank } from './support.mjs';

const [PORT, PREVIEW_PORT] = LIBRARY_PORTS;
const DEV_PORTS = [LIBRARY_PORTS[2], LIBRARY_PORTS.at(-1)];
const BASE = `http://127.0.0.1:${PORT}`;
const MODULES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../node_modules');
const TO_HTML = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../core/src/markdown/to-html.mjs');

const CONTENT_CONFIG = `import { defineCollection, z } from 'astro:content';
const pages = defineCollection({
  schema: z.object({
    title: z.string(),
    uri: z.string(),
    sections: z.array(z.discriminatedUnion('discriminant', [
      z.object({ discriminant: z.literal('prose'), value: z.object({ heading: z.string().optional(), body: z.string() }) }),
      z.object({ discriminant: z.literal('list'), value: z.object({ heading: z.string().optional(), collection: z.string().optional(), author: z.string().optional(), tag: z.string().optional() }) }),
    ])),
  }),
});
export const collections = { pages };
`;
const SITE_CONFIG = `export default {
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', fields: { url: 'uri' } },
  ],
  schema: { astro: true },
  lists: { kinds: ['list'] },
};
`;
const BODY = 'We make _small_ things.\n\n* one\n* two\n\nLast words here.';
const PAGE = `${JSON.stringify({ title: 'Home', uri: '/home/', sections: [{ discriminant: 'prose', value: { heading: 'Our story', body: BODY } }, { discriminant: 'list', value: { heading: 'Latest' } }] }, null, 2)}\n`;

// stands in for `astro dev`: the prose section drawn as Prose.astro draws it (the heading with set:html, body Markdown as HTML)
const FAKE_DEV = `import fs from 'node:fs';
import http from 'node:http';
import { markdownToHtml } from ${JSON.stringify(TO_HTML)};
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  for (const f of fs.readdirSync('src/content/pages')) {
    const d = JSON.parse(fs.readFileSync('src/content/pages/' + f, 'utf8'));
    if (d.uri !== url) continue;
    const body = (d.sections ?? []).map((s, i) => {
      const p = 'sections.' + i + '.value.';
      const h = '<h2 class="ms-prose__heading" data-ms-field="' + p + 'heading" data-ms-kind="text">' + (s.value?.heading ?? '') + '</h2>';
      const inner = s.discriminant === 'prose' ? '<div class="ms-prose__body" data-ms-field="' + p + 'body" data-ms-kind="markdown">' + markdownToHtml(s.value.body) + '</div>' : '<ul class="ms-list"><li>A post</li></ul>';
      return '<section data-ms-section="' + i + '" style="min-height:200px;padding:48px 64px">' + h + inner + '</section>';
    });
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><html><head><title>' + esc(d.title) + '</title></head><body style="margin:0;font:17px system-ui">' + body.join('') + '</body></html>');
  }
  res.writeHead(404).end('not found');
}).listen(Number(process.argv[2]), '127.0.0.1');
`;

describe('the built-in list and prose sections in the pages editor', { skip, timeout: 180_000 }, () => {
  let fx, app, browser, ctx, page, owner;
  const pass = () => `t-${crypto.randomBytes(12).toString('base64url')}`;
  const file = () => path.join(fx.site, 'src/content/pages/home.json');
  const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8'));
  const panel = () => page.locator('.msp-panel');
  const frame = () => page.frameLocator('.msp-frame');
  const save = async () => {
    await page.locator('.ms-status[data-status="dirty"]').waitFor();
    await page.locator('.msp-outline').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('.ms-status[data-status="saved"]').waitFor();
  };

  async function open(sec) {
    await ctx.clearCookies();
    await blank(page);
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent(`#/p/pages/home?sec=${sec}`)}`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.hash.startsWith('#/p/pages/home'));
    await frame().locator('[data-ms-section="0"] h2').waitFor();
    await page.waitForFunction(() => document.querySelector('.msp-frame')?.contentWindow && document.querySelector('.ms-status')?.dataset.status !== 'loading');
  }

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.mkdirSync(path.join(fx.site, 'src'), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'src/content.config.mjs'), CONTENT_CONFIG);
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG);
    fs.writeFileSync(file(), PAGE);
    fs.mkdirSync(path.join(fx.site, 'node_modules'));
    fs.symlinkSync(path.join(MODULES, 'astro'), path.join(fx.site, 'node_modules/astro'));
    fs.mkdirSync(path.join(fx.site, '.git/info'), { recursive: true });
    fs.appendFileSync(path.join(fx.site, '.git/info/exclude'), 'node_modules\nmarkstage.config.mjs\nsrc/content.config.mjs\n');
    fx.git('add', 'src/content/pages/home.json');
    fx.git('commit', '-q', '-m', 'A page');
    const editorDir = await buildEditor(path.join(fx.run, 'editor'), {
      api: '/markstage/api/',
      siteName: 'Test site',
      collections: [
        { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasUrl: true, titleKey: 'title' },
        { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', hasUrl: true },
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

  test('a list section: its filters are dropdowns of the real collections, authors and tags; the one picked is saved', async () => {
    await open(1);
    const select = (k) => panel().locator(`[data-path="sections.1.value.${k}"] select`);
    await select('author').waitFor();
    const values = (k) => select(k).locator('option').evaluateAll((els) => els.map((e) => e.value));
    assert.deepEqual(await values('collection'), ['', 'posts'], 'only the collections with a page of their own');
    assert.deepEqual(await values('author'), ['', 'alice', 'bob', 'carol']);
    assert.ok((await values('tag')).includes('news'));
    assert.equal(await select('author').locator('option').first().textContent(), 'Any');
    await select('author').selectOption('alice');
    await save();
    assert.equal(saved().sections[1].value.author, 'alice');
  });

  test('a prose section kept as Markdown: typed on the page, saved as Markdown, the untouched blocks as they were', async () => {
    await open(0);
    const last = frame().locator('[data-ms-field="sections.0.value.body"] p').last();
    await last.click();
    await frame().locator('[data-ms-field="sections.0.value.body"].ms-editing').waitFor();
    // the caret at the end of the last paragraph
    await last.evaluate((p) => {
      const r = p.ownerDocument.createRange();
      r.selectNodeContents(p);
      r.collapse(false);
      const s = p.ownerDocument.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    });
    await page.keyboard.type(' Now more.');
    await save();
    assert.equal(saved().sections[0].value.body, 'We make _small_ things.\n\n* one\n* two\n\nLast words here. Now more.');
  });

  test('a section heading that holds markup is edited as the page draws it: the words, never the tags, on the canvas', async () => {
    const d = saved();
    d.sections[0].value.heading = 'Our <em>story</em> &amp; more';
    fs.writeFileSync(file(), `${JSON.stringify(d, null, 2)}\n`);
    fx.git('commit', '-q', '-am', 'A heading with markup');
    await open(0);
    const h = frame().locator('[data-ms-field="sections.0.value.heading"]');
    assert.equal(await h.innerText(), 'Our story & more', 'the page draws it');
    await h.click();
    await frame().locator('[data-ms-field="sections.0.value.heading"].ms-editing').waitFor();
    assert.equal(await h.innerText(), 'Our story & more', 'the canvas shows the same words while it is edited');
    assert.equal(await h.locator('em').count(), 1);
    await h.evaluate((el) => {
      const r = el.ownerDocument.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      const sel = el.ownerDocument.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    });
    await page.keyboard.type(' now');
    await save();
    assert.equal(saved().sections[0].value.heading, 'Our <em>story</em> &amp; more now');
  });
});
