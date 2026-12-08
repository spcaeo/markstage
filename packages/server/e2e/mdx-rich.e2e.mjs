// Rich text in an MDX component's setting (docs/MDX.md "Rich text in a setting"), in a real browser at 1440 against a real
// server: the site names `components: { Faq: { rich: ['items.a'] }, Note: { rich: ['body'] } }`. The Faq's answers are small
// rich-text boxes (bold, italic, a link, lists) instead of plain boxes; an edited answer is saved as that one Markdown
// string (the git diff is one line, in the list's own quote style); a text setting (Note body) is a rich box too and keeps
// its paragraphs; an answer with a table stays a Markdown box. The browser opened here is closed in `after`.
//
//   npm run test:e2e -w packages/server        (part of `npm test`; e2e/run.mjs)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { loadCore } from '../src/content/converter.mjs';
import { addUser, fakeCodec, makeFixture } from '../test/helpers.mjs';
import { buildEditor } from './build-editor.mjs';
import { MDX_RICH_PORT as PORT, SHOTS, pw, skip } from './support.mjs';

const BASE = `http://127.0.0.1:${PORT}`;
const GUIDE = `---
title: Questions
---

Intro text.

<Faq
  title="Questions"
  items={[
    { q: 'What does it cost?', a: 'Nothing to start.' },
    { q: 'Can I cancel?', a: 'Any time, and it\\'s **free**.' },
    { q: 'Is there a table?', a: '| a | b |\\n| - | - |\\n| 1 | 2 |' },
  ]}
/>

<Note body="Short note." tone="calm" />
`;
const SITE_CONFIG = `export default {
  collections: [{ id: 'guides', label: 'Guides', format: 'mdx', dir: 'src/content/guides', url: '/guides/{id}/' }],
  components: { Faq: { rich: ['items.a'] }, Note: { rich: ['body'] } },
};
`;

describe('rich text in a component setting: a small editor in the side panel, written back as Markdown', { skip, timeout: 180_000 }, () => {
  let fx, app, browser, page, owner, base;
  const file = () => fs.readFileSync(path.join(fx.site, 'src/content/guides/questions.mdx'), 'utf8');
  const status = (s) => page.locator(`.ms-status[data-status="${s}"]`);
  const card = (name) => page.locator(`.ms-mdx-card[data-name="${name}"]`);
  const panel = () => page.locator('.ms-panel.is-open');
  const rows = () => panel().locator('.ms-rows .ms-order__row');
  const box = (row) => rows().nth(row).locator('.ms-rich .ProseMirror');

  before(async () => {
    fx = makeFixture({ checks: false });
    const cfgPath = path.join(fx.data, 'config.json');
    const { compat: _, ...cfg } = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
    fs.mkdirSync(path.join(fx.site, 'src/content/guides'), { recursive: true });
    fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), SITE_CONFIG);
    fs.writeFileSync(path.join(fx.site, 'src/content/guides/questions.mdx'), GUIDE);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'A guide with a FAQ');
    base = fx.git('rev-parse', 'HEAD').trim();
    const editorDir = await buildEditor(path.join(fx.run, 'editor'), {
      api: '/markstage/api/',
      siteName: 'Test site',
      collections: [{ id: 'guides', label: 'Guides', format: 'md', mdx: true, dir: 'src/content/guides', hasUrl: true, titleKey: 'title' }],
      compat: null,
      canvas: { articleClass: '', bodyClass: '' },
      components: { Faq: { rich: ['items.a'] }, Note: { rich: ['body'] } },
    });
    const config = loadConfig({ env: { MARKSTAGE_DATA_DIR: fx.data, NODE_ENV: 'test' }, overrides: { port: PORT, editorDir, collections: [] } });
    app = await createMarkstage(config, { codec: fakeCodec, core: await loadCore() });
    await app.listen(PORT, '127.0.0.1');
    app.backup.stop();
    owner = await addUser(app, { email: 'owner@example.test', name: 'Olive Owner', role: 'owner' });
    browser = await pw.chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(`${BASE}/markstage/#/sign-in?next=${encodeURIComponent('#/e/guides/questions')}`);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.hash.startsWith('#/e/guides/questions'));
  });
  after(async () => {
    await browser?.close();
    await app?.close();
  });

  test('the answers are rich boxes; one with a table stays a Markdown box', async () => {
    await card('Faq').waitFor();
    await card('Faq').locator('.ms-mdx-card__head').click();
    await panel().waitFor();
    assert.equal(await rows().count(), 3);
    // the question is a plain box; the answer is a rich box with a toolbar
    assert.equal(await rows().nth(1).getByRole('textbox', { name: 'Q', exact: true }).inputValue(), 'Can I cancel?');
    assert.equal(await rows().nth(1).getByRole('button', { name: 'Bold' }).count(), 1);
    assert.equal(await box(1).innerText(), "Any time, and it's free.");
    assert.equal(await box(1).locator('strong').innerText(), 'free');
    // the table is shown as its Markdown, with the reason
    assert.equal(await rows().nth(2).locator('.ms-rich').count(), 0);
    assert.match(await rows().nth(2).locator('textarea').inputValue(), /^\| a \| b \|/);
    assert.match(await rows().nth(2).innerText(), /shown as Markdown/);
    if (SHOTS) await page.waitForTimeout(500);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mdx-rich-faq.png') });
  });

  test('an answer made bold and saved: the diff is that one line, in the list’s quote style', async () => {
    await box(0).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Nothing to start');
    await page.keyboard.press('ControlOrMeta+a');
    await rows().nth(0).getByRole('button', { name: 'Bold' }).click();
    await status('dirty').waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    await status('saved').waitFor();
    assert.equal(file(), GUIDE.replace("a: 'Nothing to start.'", "a: '**Nothing to start**'"));
    const lines = fx.git('diff', '--unified=0', base, 'HEAD', '--', 'src/content/guides/questions.mdx').split('\n').filter((l) => /^[-+](?![-+]{2} )/.test(l));
    assert.equal(lines.length, 2);
  });

  test('an apostrophe in an answer stays escaped in the list’s single quotes; the other rows are untouched', async () => {
    await card('Faq').locator('.ms-mdx-card__head').click();
    await box(0).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type("Don't pay");
    await status('dirty').waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    await status('saved').waitFor();
    const now = file();
    assert.ok(now.includes("{ q: 'What does it cost?', a: 'Don\\'t pay' },"), now);
    assert.ok(now.includes("a: 'Any time, and it\\'s **free**.'"));
    assert.ok(now.includes("a: '| a | b |\\n| - | - |\\n| 1 | 2 |'"));
  });

  test('a text setting is a rich box too: italic, a list and a link, in paragraphs, written on one line', async () => {
    await card('Note').click();
    const body = panel().locator('[data-prop="body"] .ProseMirror');
    await body.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('First, with a ');
    await page.keyboard.press('ControlOrMeta+i');
    await page.keyboard.type('stress');
    await page.keyboard.press('ControlOrMeta+i');
    await page.keyboard.press('Enter');
    await panel().getByRole('button', { name: 'Bulleted list' }).click();
    await page.keyboard.type('one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
    await panel().getByRole('button', { name: 'Link' }).click();
    await panel().getByLabel('Link for body').fill('/pricing/');
    await page.keyboard.press('Enter');
    await status('dirty').waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    await status('saved').waitFor();
    // the list is written the way Markstage writes every list (`-   `)
    assert.ok(file().includes('<Note body="First, with a *stress*&#10;&#10;-   one&#10;-   [two](/pricing/)" tone="calm" />'), file());
    // the other setting is a plain box
    assert.equal(await panel().locator('[data-prop="tone"] input').inputValue(), 'calm');
  });

  test('the file reads back the same: reopen the card and the boxes show the saved text', async () => {
    await card('Faq').locator('.ms-mdx-card__head').click();
    assert.equal(await box(1).locator('strong').innerText(), 'free');
    await card('Note').click();
    assert.equal(await panel().locator('[data-prop="body"] .ProseMirror li').count(), 2);
    assert.equal(await panel().locator('[data-prop="body"] .ProseMirror a').getAttribute('href'), '/pricing/');
  });
});
