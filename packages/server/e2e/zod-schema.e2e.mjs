// A JSON page whose field types come from the site's own Astro schema (site config `schema: {astro: true}`), in a real
// browser at 1440 against a real server: "Add section" offers every section kind of the schema although the page has
// only a hero; a choice (`z.enum`) is a dropdown with no "(none)", showing its default while the file says nothing,
// and picking the other value writes it; picking the default again takes the key out of the file. A section's choice
// shows the site's labels (`schema.labels`), a multi-line text stays a text area, an optional field the file does not
// have is not listed, and a save writes only the one change. The browser opened here is closed in `after`.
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

const CONTENT_CONFIG = `import { defineCollection, z } from 'astro:content';
const pages = defineCollection({
  schema: z.object({
    title: z.string(),
    uri: z.string(),
    sections: z.array(z.discriminatedUnion('discriminant', [
      z.object({ discriminant: z.literal('hero'), value: z.object({ heading: z.string(), tone: z.enum(['light', 'dark']).default('light') }) }),
      z.object({ discriminant: z.literal('faq'), value: z.object({ heading: z.string(), items: z.array(z.object({ q: z.string(), a: z.string() })).default([]) }) }),
      z.object({ discriminant: z.literal('cta'), value: z.object({ heading: z.string() }) }),
      z.object({ discriminant: z.literal('band'), value: z.object({ heading: z.string(), lead: z.string().optional(), note: z.string().optional(), spacing: z.enum(['normal', 'extra-wide']).default('normal') }) }),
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
  schema: { astro: true, labels: { spacing: { normal: 'Normal width' } } },
};
`;
// a band section: a multi-line lead the schema calls plain text, no note (optional), no spacing (its default)
const ABOUT = `${JSON.stringify({ title: 'About', uri: '/about/', sections: [{ discriminant: 'band', value: { heading: 'About us', lead: 'First line\nSecond line' } }] }, null, 2)}\n`;
const PAGE = '{\n  "title": "Home",\n  "uri": "/home/",\n  "sections": [\n    {\n      "discriminant": "hero",\n      "value": {\n        "heading": "Welcome"\n      }\n    }\n  ]\n}\n';

// stands in for `astro dev`: each section's heading marked as the astro integration marks it
const FAKE_DEV = `import fs from 'node:fs';
import http from 'node:http';
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  for (const f of fs.readdirSync('src/content/pages')) {
    const d = JSON.parse(fs.readFileSync('src/content/pages/' + f, 'utf8'));
    if (d.uri !== url) continue;
    const body = (d.sections ?? []).map((s, i) => '<section data-ms-section="' + i + '" style="min-height:200px;padding:48px 64px"><h2 data-ms-field="sections.' + i + '.value.heading" data-ms-kind="text">' + esc(s.value?.heading ?? s.discriminant) + '</h2></section>');
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><html><head><title>' + esc(d.title) + '</title></head><body style="margin:0;font:17px system-ui">' + body.join('') + '</body></html>');
  }
  res.writeHead(404).end('not found');
}).listen(Number(process.argv[2]), '127.0.0.1');
`;

describe('a JSON page with the types of the site’s Astro schema', { skip, timeout: 180_000 }, () => {
  let fx, app, browser, ctx, page, owner;
  const pass = () => `t-${crypto.randomBytes(12).toString('base64url')}`;
  const file = () => path.join(fx.site, 'src/content/pages/home.json');
  const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8'));
  const aboutFile = () => path.join(fx.site, 'src/content/pages/about.json');
  const panel = () => page.locator('.msp-panel');
  const frame = () => page.frameLocator('.msp-frame');

  before(async () => {
    fx = makeFixture({ checks: false });
    fs.mkdirSync(path.join(fx.site, 'src'), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'src/content.config.mjs'), CONTENT_CONFIG);
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG);
    fs.writeFileSync(file(), PAGE);
    fs.writeFileSync(aboutFile(), ABOUT);
    // the site's own zod, found the way a real site finds it (astro/zod); only that package is linked, so nothing the
    // server writes into the site's node_modules reaches the repo's
    fs.mkdirSync(path.join(fx.site, 'node_modules'));
    fs.symlinkSync(path.join(MODULES, 'astro'), path.join(fx.site, 'node_modules/astro'));
    fs.mkdirSync(path.join(fx.site, '.git/info'), { recursive: true });
    fs.appendFileSync(path.join(fx.site, '.git/info/exclude'), 'node_modules\nmarkstage.config.mjs\nsrc/content.config.mjs\n');
    fx.git('add', 'src/content/pages/home.json', 'src/content/pages/about.json');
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

  async function open(id = 'home') {
    await ctx.clearCookies();
    await blank(page);
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent(`#/p/pages/${id}?sec=0`)}`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.hash.startsWith(`#/p/pages/${id}`));
    await frame().locator('[data-ms-section="0"] h2').waitFor();
    await page.waitForFunction(() => document.querySelector('.msp-frame')?.contentWindow && document.querySelector('.ms-status')?.dataset.status !== 'loading');
  }

  test('Add section offers every kind of the schema, though the page has only a hero', async () => {
    await open();
    await page.locator('.msp-outline__add').click();
    const kinds = await page.locator('.msp-picker__kind').evaluateAll((els) => els.map((e) => e.dataset.kind));
    assert.deepEqual(kinds.sort(), ['band', 'cta', 'faq', 'hero']);
    await page.keyboard.press('Escape');
  });

  test('a choice is a dropdown: its default shown, no "(none)", the other value saved, the default takes the key out', async () => {
    await open();
    const select = panel().locator('[data-path="sections.0.value.tone"] select');
    await select.waitFor();
    assert.deepEqual(await select.locator('option').evaluateAll((els) => els.map((e) => e.value)), ['light', 'dark']);
    assert.equal(await select.inputValue(), 'light', 'the file says nothing: the schema’s default shows');
    await select.selectOption('dark');
    await page.locator('.ms-status[data-status="dirty"]').waitFor();
    await page.locator('.msp-outline').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('.ms-status[data-status="saved"]').waitFor();
    assert.equal(saved().sections[0].value.tone, 'dark');
    await select.selectOption('light');
    await page.locator('.ms-status[data-status="dirty"]').waitFor();
    await page.locator('.msp-outline').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('.ms-status[data-status="saved"]').waitFor();
    assert.equal('tone' in saved().sections[0].value, false, 'a value equal to its default is not written');
    assert.deepEqual(Object.keys(saved().sections[0].value), ['heading']);
  });

  test('a section’s choice has the site’s labels; a multi-line text stays a text area; an absent optional field is not listed; a save writes only that change', async () => {
    await open('about');
    const select = panel().locator('[data-path="sections.0.value.spacing"] select');
    await select.waitFor();
    const options = await select.locator('option').evaluateAll((els) => els.map((e) => [e.value, e.textContent]));
    assert.deepEqual(options, [
      ['normal', 'Normal width'],
      ['extra-wide', 'Extra wide'],
    ], 'a label from the config; without one, the value as words');
    assert.equal(await select.inputValue(), 'normal', 'the file says nothing: the default shows');
    const lead = panel().locator('[data-path="sections.0.value.lead"] textarea');
    assert.equal(await lead.count(), 1, 'the schema says plain text, the data is two lines: a text area');
    assert.equal(await lead.inputValue(), 'First line\nSecond line');
    assert.equal(await panel().locator('[data-path="sections.0.value.heading"]').count(), 1);
    assert.equal(await panel().locator('[data-path="sections.0.value.note"]').count(), 0, 'an optional field the file does not have is not listed');
    await select.selectOption('extra-wide');
    await page.locator('.ms-status[data-status="dirty"]').waitFor();
    await page.locator('.msp-outline').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('.ms-status[data-status="saved"]').waitFor();
    const want = JSON.parse(ABOUT);
    want.sections[0].value.spacing = 'extra-wide';
    assert.deepEqual(JSON.parse(fs.readFileSync(aboutFile(), 'utf8')), want, 'only the choice was written');
    assert.equal(fs.readFileSync(aboutFile(), 'utf8').replace(/,\n\s*"spacing": "extra-wide"/, ''), ABOUT, 'nothing else in the file moved');
  });
});
