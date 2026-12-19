// The page agent taking a page with unsaved changes (src/pages/agent.ts, draw.ts), in a real browser (headless
// Chromium): between the swap and the editor's next word on what each field holds nothing on the page can be edited, a
// field typed in place goes back to the drawing's words, and a <noscript> stays the text it is in a loaded page.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { build } from 'vite';

let browser: Browser;
let agent: string;
before(async () => {
  const out = await build({ configFile: false, logLevel: 'error', build: { write: false, minify: false, lib: { entry: path.join(import.meta.dirname, '../src/pages/agent.ts'), formats: ['iife'], name: 'PageAgent', fileName: () => 'a.js' } } });
  agent = ([out].flat()[0] as { output: { code: string }[] }).output[0]!.code;
  browser = await chromium.launch();
});
after(() => browser?.close());

type Win = Window & { PageAgent: { install: (w: Window, send: (m: object) => void) => { receive: (m: object) => void } }; sent: { markstage: string; ok?: boolean }[]; agent: { receive: (m: object) => void }; ran?: string[] };

const section = (i: number, inner: string, attrs = '') => `<section data-ms-section="${i}"${attrs}>${inner}</section>`;
const heading = (i: number, text: string) => `<h2 data-ms-field="sections.${i}.value.heading" data-ms-kind="text">${text}</h2>`;
const doc = (body: string, head = '') => `<!doctype html><html><head><title>t</title><style>section{padding:20px}</style>${head}</head><body><main>${body}</main></body></html>`;

/** A page as the site serves it, with the agent in it; every request it makes is noted and answered with nothing. */
async function open(html: string): Promise<{ page: Page; asked: string[]; tell: (m: object) => Promise<void>; sent: () => Promise<Win['sent']> }> {
  const page = await browser.newPage();
  const asked: string[] = [];
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: html });
    asked.push(u.pathname);
    return r.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://page.example.test/');
  await page.addScriptTag({ content: agent });
  await page.evaluate(() => {
    const w = window as unknown as Win;
    w.sent = [];
    w.agent = w.PageAgent.install(window, (m) => w.sent.push(m as Win['sent'][0]));
  });
  const tell = (m: object) => page.evaluate((x) => (window as unknown as Win).agent.receive(x), m);
  return { page, asked, tell, sent: () => page.evaluate(() => (window as unknown as Win).sent.splice(0)) };
}

test('sections swapped about: a click before the editor has said what they hold now edits nothing', async () => {
  const was = doc(section(0, heading(0, 'Alpha')) + section(1, heading(1, 'Beta') + '<a href="/away">away</a>'));
  const now = doc(section(0, heading(0, 'Beta') + '<a href="/away">away</a>') + section(1, heading(1, 'Alpha')));
  const { page, tell, sent } = await open(was);
  await tell({ markstage: 'page:on', values: { 'sections.0.value.heading': 'Alpha', 'sections.1.value.heading': 'Beta' } });
  await tell({ markstage: 'page:draw', id: 5, html: now, base: was });
  assert.equal((await sent()).at(-1)!.ok, true);
  // at once, before page:on: the old map says section 0 holds "Alpha"
  await page.locator('[data-ms-section="0"] h2').click();
  await page.keyboard.type('x');
  await page.locator('[data-ms-section="0"] a').click();
  await page.locator('[data-ms-section="1"]').click({ position: { x: 2, y: 2 } });
  // nor are words for the old numbers taken
  await tell({ markstage: 'page:values', values: { 'sections.0.value.heading': 'Old zero' } });
  assert.deepEqual(await sent(), []);
  assert.deepEqual(await page.locator('h2').allTextContents(), ['Beta', 'Alpha']);
  assert.equal(new URL(page.url()).pathname, '/');
  // told what they hold: it is edited, from its own words
  await tell({ markstage: 'page:on', values: { 'sections.0.value.heading': 'Beta', 'sections.1.value.heading': 'Alpha' } });
  await page.locator('[data-ms-section="0"] h2').click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  assert.deepEqual((await sent()).filter((m) => m.markstage === 'page:edit'), [{ markstage: 'page:edit', path: 'sections.0.value.heading', value: 'Beta!' }]);
  await page.close();
});

test('words typed on the page that are undone: the drawing’s words come back, though its source did not change', async () => {
  const md = '<div data-ms-field="sections.0.value.body" data-ms-kind="markdown"><p>As saved</p></div>';
  const page0 = doc(section(0, `<div class="in">${heading(0, 'Alpha')}${md}</div>`) + section(1, heading(1, 'Beta')));
  const { page, tell, sent } = await open(page0);
  const on = { markstage: 'page:on', values: { 'sections.0.value.heading': 'Alpha', 'sections.1.value.heading': 'Beta' } };
  await tell(on);
  await page.evaluate(() => document.querySelectorAll('section').forEach((el, i) => ((el as HTMLElement & { was?: number }).was = i)));
  await page.locator('p').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' and more');
  await page.locator('[data-ms-section="1"]').click({ position: { x: 2, y: 2 } });
  assert.equal(await page.locator('p').textContent(), 'As saved and more');
  await tell({ markstage: 'page:values', values: { 'sections.0.value.heading': 'From the panel' } });
  await sent();
  await tell({ markstage: 'page:draw', id: 5, html: page0, base: page0 });
  assert.equal((await sent()).at(-1)!.ok, true);
  assert.equal(await page.locator('p').textContent(), 'As saved');
  assert.equal(await page.locator('[data-ms-section="0"] h2').textContent(), 'Alpha');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('section')].map((el) => (el as HTMLElement & { was?: number }).was)), [0, 1], 'the same elements');
  await page.close();
});

test('a <noscript> in a new section is text, at any depth: nothing in it loads, runs or shows', async () => {
  const inner = (n: string) => `<img src="/${n}.png" onerror="(window.ran??=[]).push('${n}')"><script>(window.ran??=[]).push('${n}-script')</script><iframe src="/${n}-frame"></iframe><p class="no">No scripts here</p>`;
  const noscript = (n: string) => `<noscript>${inner(n)}</noscript>`;
  const was = doc(section(0, heading(0, 'Alpha')));
  const now = doc(
    section(0, `${heading(0, 'Alpha')}<ul><li>${noscript('deep')}</li></ul>${noscript('top')}<template>${noscript('template')}</template><div data-ms-field="sections.0.value.body" data-ms-kind="rich"><p>Hi</p>${noscript('field')}</div>`),
    '<noscript><link rel="stylesheet" href="/head.css"><style>h2{color:red}</style></noscript>',
  );
  const { page, asked, tell, sent } = await open(was);
  await tell({ markstage: 'page:on', values: {} });
  await tell({ markstage: 'page:draw', id: 5, html: now, base: was });
  assert.equal((await sent()).at(-1)!.ok, true);
  // a script of the site puts what is in the template on the page
  await page.evaluate(() => document.querySelector('section')!.append(document.querySelector('template')!.content.cloneNode(true)));
  // and a second drawing changes words beside one, where the section stands
  await tell({ markstage: 'page:on', values: {} });
  await tell({ markstage: 'page:draw', id: 6, html: now.replace('<p>Hi</p>', '<p>Hello</p>') });
  assert.equal((await sent()).at(-1)!.ok, true);
  await page.waitForTimeout(400);
  const found = await page.evaluate(() => ({ ran: (window as unknown as Win).ran ?? [], of: [...document.querySelectorAll('noscript')].map((n) => [n.children.length, n.textContent!.includes('<img')]), shown: document.querySelectorAll('p.no, iframe, img').length, head: document.head.querySelectorAll('link[rel=stylesheet]').length }));
  assert.deepEqual(found.ran, []);
  assert.deepEqual(asked.filter((p) => p !== '/favicon.ico'), []);
  assert.equal(found.of.length >= 3, true);
  assert.ok(found.of.every(([n, text]) => n === 0 && text), JSON.stringify(found.of));
  assert.equal(found.shown, 0);
  assert.equal(found.head, 0);
  assert.equal(await page.locator('p', { hasText: 'Hello' }).count(), 1);
  await page.close();
});

test('a swap that breaks half-way: the page says so, and edits nothing with the numbers it had', async () => {
  const was = doc(section(0, heading(0, 'Alpha')) + section(1, heading(1, 'Beta')));
  const now = doc(section(0, heading(0, 'Beta')) + section(1, `${heading(1, 'Alpha')}<p>new</p>`));
  const { page, tell, sent } = await open(was);
  await tell({ markstage: 'page:on', values: { 'sections.0.value.heading': 'Alpha', 'sections.1.value.heading': 'Beta' } });
  await page.evaluate(() => {
    document.importNode = () => {
      throw new Error('broken');
    };
  });
  await tell({ markstage: 'page:draw', id: 5, html: now, base: was });
  const last = (await sent()).at(-1) as unknown as Record<string, unknown>;
  assert.deepEqual([last.ok, last.failed], [false, true]);
  await page.locator('h2').first().click();
  assert.deepEqual(await sent(), []);
  await page.close();
});

test('told to wait while its sections move about: nothing new is edited or picked, what is being typed goes on', async () => {
  const was = doc(['Alpha', 'Beta', 'Gamma'].map((t, i) => section(i, heading(i, t))).join(''));
  const { page, tell, sent } = await open(was);
  const values = Object.fromEntries(['Alpha', 'Beta', 'Gamma'].map((t, i) => [`sections.${i}.value.heading`, t]));
  await tell({ markstage: 'page:on', values });
  const h = (i: number) => page.locator(`[data-ms-section="${i}"] h2`);
  await h(1).click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await sent();
  // another section was taken out: the words under way are not cut off
  await tell({ markstage: 'page:wait', gone: [0] });
  await page.keyboard.type('!');
  assert.deepEqual(await sent(), [{ markstage: 'page:edit', path: 'sections.1.value.heading', value: 'Beta!!' }]);
  // a click elsewhere ends them and begins nothing; the editor is told, so it can say why
  await h(2).click();
  await page.keyboard.type('lost');
  assert.deepEqual(await sent(), [{ markstage: 'page:editing', on: false }, { markstage: 'page:waiting' }]);
  await page.locator('[data-ms-section="2"]').click({ position: { x: 2, y: 2 } });
  assert.deepEqual(await sent(), [], 'no section is picked by its old number');
  assert.deepEqual(await page.locator('h2').allTextContents(), ['Alpha', 'Beta!!', 'Gamma']);
  // let go again: it is edited as ever, but what is locked
  await tell({ markstage: 'page:on', values, locked: ['sections.0.value.heading'] });
  await h(2).click();
  await page.keyboard.press('End');
  await page.keyboard.type('?');
  assert.deepEqual((await sent()).filter((m) => m.markstage === 'page:edit'), [{ markstage: 'page:edit', path: 'sections.2.value.heading', value: 'Gamma?' }]);
  // the section that is typed in is the one taken out: the typing ends, and the page says so
  await tell({ markstage: 'page:wait', gone: [2] });
  assert.deepEqual(await sent(), [{ markstage: 'page:editing', on: false }]);
  assert.equal(await page.locator('[contenteditable]').count(), 0);
  // the same when the page was not told to wait first
  await tell({ markstage: 'page:on', values });
  await h(1).click();
  await sent();
  await tell({ markstage: 'page:on', values, locked: ['sections.1.value.heading'] });
  assert.deepEqual(await sent(), [{ markstage: 'page:editing', on: false }]);
  await page.close();
});
