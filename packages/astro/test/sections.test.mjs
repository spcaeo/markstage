// The built-in sections at build time (docs/SECTIONS.md), in a real Astro build of test/fixtures/sections-site.
// The list section (@markstage/astro/lists and List.astro): the blog page lists its posts. Only live posts; newest
// first; the first two shown, the rest waiting for "Load more"; chips by tag; a links look. Then a new post is listed
// by the next build by itself. The prose section (Prose.astro): Markdown or HTML, each part bound as its kind.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { listItems } from '../src/lists.mjs';
import { normalizeConfig } from '../src/config.mjs';
import { buildSite } from './build-site.mjs';

const fixture = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/sections-site');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-sections-'));
const root = fixture;
let html = '';
const saved = { preview: process.env.MARKSTAGE_PREVIEW, time: process.env.MARKSTAGE_BUILD_TIME };

before(async () => {
  delete process.env.MARKSTAGE_PREVIEW;
  process.env.MARKSTAGE_BUILD_TIME = '2026-12-08T00:00:00Z';
  await buildSite({ root, outDir: path.join(tmp, 'dist'), logLevel: 'error', cacheDir: path.join(tmp, 'cache') });
  html = fs.readFileSync(path.join(tmp, 'dist/blog/index.html'), 'utf8');
}, { timeout: 240_000 });
after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const [k, v] of [['MARKSTAGE_PREVIEW', saved.preview], ['MARKSTAGE_BUILD_TIME', saved.time]]) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const titles = (h) => [...h.matchAll(/class="ms-list__link"[^>]*>([^<]*)</g)].map((m) => m[1]);

test('the blog page lists the live posts, newest first; a draft and a post scheduled for later are not there', () => {
  const main = html.split('id="sitemap"')[0];
  assert.deepEqual(titles(main), ['Post 5', 'Post 4', 'Post 3', 'Post 2', 'Post 1']);
  assert.doesNotMatch(html, /A draft|Later/);
});

test('load more: the first two show, the rest are in the page, hidden, with the button', () => {
  const items = [...html.split('id="sitemap"')[0].matchAll(/<li class="ms-list__item"[^>]*>/g)].map((m) => m[0]);
  assert.deepEqual(items.map((li) => /\shidden/.test(li)), [false, false, true, true, true]);
  assert.match(html, /<button type="button" class="ms-list__more"[^>]*>Load more<\/button>/);
  assert.match(html, /data-page-size="2"/);
});

test('chips: All, then one per tag; each item says its tags', () => {
  assert.match(html, /aria-pressed="true" data-tag=""[^>]*>All</);
  assert.match(html, /data-tag="guides"[^>]*>guides</);
  assert.match(html, /data-tag="news"[^>]*>news</);
  assert.match(html, /data-tags="\[&quot;news&quot;\]"/);
});

test('the links look: a plain list of links (an HTML sitemap), no pictures, dates or excerpts', () => {
  const part = html.split('id="sitemap"')[1];
  assert.deepEqual(titles(part), ['Post 4']);
  assert.doesNotMatch(part, /ms-list__excerpt|ms-list__date/);
  assert.match(part, /ms-list--links/);
});

test('the script is a module file, not a framework: nothing but show and hide', () => {
  const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  const inline = [...html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
  const code = scripts.map((s) => fs.readFileSync(path.join(tmp, 'dist', s), 'utf8')).join('\n') + inline;
  assert.match(code, /data-ms-list/);
  assert.ok(code.length < 4000, `the script is ${code.length} bytes`);
});

test('a new post is listed by itself (listItems reads the files again), and the preview lists every post', async () => {
  const cfg = normalizeConfig((await import(path.join(root, 'markstage.config.mjs'))).default, root);
  const added = path.join(root, 'content/posts/post-6.md');
  fs.writeFileSync(added, '---\ntitle: Post 6\ndate: 2026-06-01\ntags: [news]\n---\n\nNew.\n');
  try {
    assert.deepEqual((await listItems({ limit: 2 }, { config: cfg })).map((i) => i.title), ['Post 6', 'Post 5']);
    process.env.MARKSTAGE_PREVIEW = '1';
    assert.deepEqual((await listItems({ limit: 2 }, { config: cfg })).map((i) => i.title), ['Later', 'A draft']);
  } finally {
    delete process.env.MARKSTAGE_PREVIEW;
    fs.rmSync(added, { force: true });
  }
});

test('a query that is not right stops the build in plain words', async () => {
  const cfg = normalizeConfig((await import(path.join(root, 'markstage.config.mjs'))).default, root);
  await assert.rejects(listItems({ collection: 'nope' }, { config: cfg }), /there is no collection "nope"/);
});

// --- the prose section (Prose.astro)
const about = () => fs.readFileSync(path.join(tmp, 'dist/about/index.html'), 'utf8');
const part = (h, id) => h.split(`id="${id}"`)[1].split('</section>')[0];

test('prose kept as Markdown: drawn as HTML, a script link dropped; heading and text bound (text, markdown)', () => {
  const h = part(about(), 'md');
  assert.match(h, /<h2 class="ms-prose__heading" data-test-field="heading" data-test-kind="text">Our story<\/h2>/);
  assert.match(h, /<div class="ms-prose__body prose" data-test-field="body" data-test-kind="markdown"><p>We make <em>things<\/em>.<\/p>\s*<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(h, /<a href="\/help\/">help<\/a> or bad\./);
  assert.doesNotMatch(h, /javascript/);
});

test('prose kept as HTML: written as it is, bound as rich; the heading level a prop; no heading, no element', () => {
  const h = part(about(), 'html');
  assert.match(h, /<h3 class="ms-prose__heading"[^>]*>Terms<\/h3>/);
  assert.match(h, /data-test-kind="rich"><p>Plain <strong>terms<\/strong>.<\/p><\/div>/);
  const plain = part(about(), 'plain');
  assert.doesNotMatch(plain, /<h\d/);
  assert.match(plain, /<div class="ms-prose__body"><p>No heading.<\/p><\/div>/);
});
