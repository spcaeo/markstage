// The landing pages: every section kind is drawn somewhere, each page has one h1 and headings in order, no page links to
// the booking calendar, every call to action opens the booking dialog (data-cta), every picture has alt text, and
// nothing outside the shared component talks to the clipboard.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { before, test } from 'node:test';
import { build, builtPages, root } from './pages-helpers.mjs';

let pages;
before(() => {
  build();
  pages = builtPages();
});
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('every section kind is drawn in a built page', () => {
  const kinds = [...read('src/lib/schema/sections.ts').match(/SECTION_KINDS = \[([^\]]+)\]/)[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);
  assert.equal(kinds.length, 16);
  const drawn = new Set(pages.flatMap((p) => [...p.html.matchAll(/data-kind="([a-z-]+)"/g)].map((m) => m[1])));
  assert.deepEqual(kinds.filter((k) => !drawn.has(k)), [], 'kinds no built page draws');
});

test('the home page is rich: hero, logos, stats, feature, cards with icons, process, testimonials, faq, cta', () => {
  const home = pages.find((p) => p.url === '/').html;
  for (const k of ['hero', 'logos', 'stats', 'feature', 'cards', 'process', 'testimonials', 'faq', 'cta']) assert.match(home, new RegExp(`data-kind="${k}"`), k);
  assert.match(home, /class="card__icon"[^>]*><svg/, 'cards carry icons');
  assert.match(home, /data-count="\d+"/, 'stats count up');
  assert.match(home, /"@type":\s*"FAQPage"/, 'the questions go to the search tags');
});

test('one h1 a page, and headings never skip a level', () => {
  for (const p of pages) {
    const levels = [...p.html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
    assert.equal(levels.filter((l) => l === 1).length, 1, `${p.url} has one h1`);
    let prev = 0;
    for (const l of levels) {
      assert.ok(l <= prev + 1, `${p.url}: h${l} after h${prev}`);
      prev = l;
    }
  }
});

test('no page links to the booking calendar outside the booking dialog', () => {
  const site = JSON.parse(read('src/content/settings/site.json'));
  const host = new URL(site.booking.url).host;
  // the one place the calendar's address belongs: the dialog every call to action opens
  const outside = (html) => html.replace(/<dialog\b[^>]*\bdata-cta-dialog\b[\s\S]*?<\/dialog>/g, '');
  for (const p of pages) assert.ok(!outside(p.html).includes(host), `${p.url} mentions ${host} outside the dialog`);
});

test('every call to action has data-cta, and every page has the header one', () => {
  for (const p of pages) {
    const tags = [...p.html.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
    // a link to the contact page from a page's own text is a call to action: it opens the dialog. (A named link to
    // another page of the site, such as the offer box's main button, is only named: data-cta-source without data-cta.)
    for (const tag of tags.filter((t) => /data-cta-source=/.test(t) && /href="[^"]*\/contact\//.test(t))) assert.match(tag, /\sdata-cta(=|\s|>)/, `${p.url}: ${tag.slice(0, 120)}`);
    assert.ok(tags.some((t) => /data-cta-source="header"/.test(t) && /\sdata-cta(=|\s|>)/.test(t)), `${p.url} has the header call to action`);
  }
});

test('every picture has an alt attribute (an empty one is allowed here; test/seo.test.mjs makes an empty one mark the picture decorative)', () => {
  for (const p of pages) for (const m of p.html.matchAll(/<img\b[^>]*>/g)) assert.match(m[0], /\salt(=|\s|>)/, `${p.url}: ${m[0].slice(0, 100)}`);
});

test('the copy and open controls come from the one shared component', () => {
  const allowed = new Set(['src/components/ui/CopyOpen.astro', 'src/components/ui/copy-open.ts', 'src/components/ui/copy-html.mjs']);
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (/\.(astro|ts|mjs|js)$/.test(e.name) && !allowed.has(rel) && /navigator\.clipboard|data-copy=|\bdata-copy\b(?!-)/.test(read(rel))) hits.push(rel);
    }
  };
  walk('src');
  assert.deepEqual(hits, [], 'build the control with ui/CopyOpen.astro or ui/copy-html.mjs');
});

test('the thank-you page is plain and kept out of search', () => {
  const thanks = pages.find((p) => p.url === '/thank-you/').html;
  assert.match(thanks, /data-frame="plain"/);
  assert.match(thanks, /<meta name="robots" content="noindex/);
});
