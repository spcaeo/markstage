// A list setting of an MDX component in the editor (docs/MDX.md "Lists and groups"), in a real browser at 1440 against
// a real server: a Faq with `items={[{ q, a }, ...]}` and a Hero with `cta={{ label, href }}`. The card's panel shows the
// items as rows with a box for each field and the group as boxes; a changed answer is saved as that one text (the diff is
// one line); an item added from the panel is written in the list's own style (single quotes, a row each, a trailing
// comma); a list that holds code stays read-only. The browser opened here is closed in `after`.
//
//   npm run test:e2e -w packages/server        (part of `npm test`; e2e/run.mjs)
//
// Ports: its own (support.mjs MDX_PORT; the files run one at a time). Screenshots go to MARKSTAGE_E2E_SHOTS when it is set.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createMarkstage, loadConfig } from '../src/app.mjs';
import { loadCore } from '../src/content/converter.mjs';
import { addUser, fakeCodec, makeFixture } from '../test/helpers.mjs';
import { buildEditor } from './build-editor.mjs';
import { MDX_PORT as PORT, SHOTS, pw, skip } from './support.mjs';

const BASE = `http://127.0.0.1:${PORT}`;
const GUIDE = `---
title: Questions
---

Intro text.

<Faq
  title="Questions"
  items={[
    { q: 'What does it cost?', a: 'Nothing to start.' },
    { q: 'Can I cancel?', a: 'Any time.' },
  ]}
/>

<Hero cta={{ label: 'Go', href: '/go/' }} rows={getRows()} />
`;
const SITE_CONFIG = `export default {
  collections: [{ id: 'guides', label: 'Guides', format: 'mdx', dir: 'src/content/guides', url: '/guides/{id}/' }],
};
`;

describe('a list setting of an MDX component: edited as rows in the side panel', { skip, timeout: 180_000 }, () => {
  let fx, app, browser, page, owner, base;
  const file = () => fs.readFileSync(path.join(fx.site, 'src/content/guides/questions.mdx'), 'utf8');
  const status = (s) => page.locator(`.ms-status[data-status="${s}"]`);
  const card = (name) => page.locator(`.ms-mdx-card[data-name="${name}"]`);
  const panel = () => page.locator('.ms-panel.is-open');
  const rows = () => panel().locator('.ms-rows .ms-order__row');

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

  test('the Faq card: items as rows with a box for each field; the group as boxes; code stays read-only', async () => {
    await card('Faq').waitFor();
    await card('Faq').locator('.ms-mdx-card__head').click();
    await panel().waitFor();
    assert.equal(await panel().locator('[data-prop="items"]').innerText(), 'items');
    assert.equal(await rows().count(), 2);
    assert.equal(await rows().nth(1).getByRole('textbox', { name: 'Q', exact: true }).inputValue(), 'Can I cancel?');
    assert.equal(await rows().nth(1).getByRole('textbox', { name: 'A', exact: true }).inputValue(), 'Any time.');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mdx-lists-faq.png') });
    await card('Hero').click();
    assert.equal(await panel().locator('[data-prop="cta.label"] input').inputValue(), 'Go');
    assert.match(await panel().locator('.ms-mdx-prop[data-prop="rows"]').innerText(), /getRows\(\)[\s\S]*Code: kept as written/);
  });

  test('an answer changed and saved: the diff is that one line', async () => {
    await card('Faq').locator('.ms-mdx-card__head').click();
    await rows().nth(0).getByRole('textbox', { name: 'A', exact: true }).fill('Free to start.');
    await status('dirty').waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    await status('saved').waitFor();
    assert.equal(file(), GUIDE.replace("a: 'Nothing to start.'", "a: 'Free to start.'"));
    const lines = fx.git('diff', '--unified=0', base, 'HEAD', '--', 'src/content/guides/questions.mdx').split('\n').filter((l) => /^[-+](?![-+]{2} )/.test(l));
    assert.equal(lines.length, 2);
  });

  test('an item added: written in the list’s own style; a group field changed in place', async () => {
    await card('Faq').locator('.ms-mdx-card__head').click();
    await panel().getByRole('button', { name: /Add item/ }).click();
    await rows().nth(2).getByRole('textbox', { name: 'Q', exact: true }).fill('Is there a trial?');
    await rows().nth(2).getByRole('textbox', { name: 'A', exact: true }).fill('Yes.');
    await card('Hero').click();
    await panel().locator('[data-prop="cta.label"] input').fill('Start');
    await status('dirty').waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    await status('saved').waitFor();
    assert.equal(
      file(),
      GUIDE.replace("a: 'Nothing to start.'", "a: 'Free to start.'")
        .replace("    { q: 'Can I cancel?', a: 'Any time.' },\n", "    { q: 'Can I cancel?', a: 'Any time.' },\n    { q: 'Is there a trial?', a: 'Yes.' },\n")
        .replace("label: 'Go'", "label: 'Start'"),
    );
  });
});
