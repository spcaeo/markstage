// The articles area: every part is in the built HTML of the demo posts, each post has one h1, the FAQ data equals the
// visible FAQ, the video block holds no player before a click, post addresses are /<topic path>/<slug>/, the lists and
// the authors' pages are built, and reading time and dates are on every post.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { REGIONAL_DIRS } from './copies.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const content = (dir) => path.join(root, 'src/content', dir);
// the built HTML as text; a bare attribute the HTML reader writes as data-x="" is read as data-x
const read = (p) => fs.readFileSync(path.join(dist, p, 'index.html'), 'utf8').replace(/(\sdata-[a-z-]+)=""/g, '$1');
const exists = (p) => fs.existsSync(path.join(dist, p, 'index.html'));

/** The settings written above a post (flat keys and one level of nesting are enough here). */
function frontmatter(text) {
  const block = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
  return Object.fromEntries([...block.matchAll(/^(\w+): (.*)$/gm)].map(([, k, v]) => [k, v.replace(/^"|"$/g, '')]));
}
const topics = Object.fromEntries(
  fs.readdirSync(content('topics')).map((f) => [f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(content('topics'), f), 'utf8'))]),
);
const posts = fs.readdirSync(content('posts')).filter((f) => f.endsWith('.md')).map((f) => {
  const text = fs.readFileSync(path.join(content('posts'), f), 'utf8');
  const fm = frontmatter(text);
  const slug = fm.slug ?? f.replace(/\.md$/, '');
  return { slug, fm, text, address: `${topics[fm.topic].path}${slug}/`.replace(/^\/|\/$/g, '') };
});
const guide = posts.find((p) => p.slug === 'article-style-guide');

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'");
const words = (html) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const count = (html, re) => (html.match(re) ?? []).length;
// every thing in the page's structured data: Seo.astro prints one graph, and a lone object counts too
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
  const d = JSON.parse(m[1]);
  return Array.isArray(d['@graph']) ? d['@graph'] : [d];
});

before(() => {
  execFileSync('npx', ['astro', 'build'], { cwd: root, stdio: 'pipe' });
});

test('there are eight demo posts in three topics, and every one is built at /<topic path>/<slug>/', () => {
  assert.equal(posts.length, 8);
  assert.deepEqual(Object.keys(topics).sort(), ['guides', 'insights', 'playbooks']);
  assert.equal(topics.guides.path, '/guides/');
  for (const p of posts) {
    assert.ok(exists(p.address), `${p.slug} is built at /${p.address}/`);
    assert.ok(!exists(`blog/${p.slug}`), `${p.slug} is not also at /blog/${p.slug}/`);
    for (const dir of REGIONAL_DIRS) assert.ok(exists(`${dir}/${p.address}`), `${p.slug} has its copy under /${dir}/`);
  }
});

test('each post has one h1 and its headings never skip a level', () => {
  for (const p of posts) {
    const html = read(p.address);
    assert.equal(count(html, /<h1[\s>]/g), 1, `${p.slug}: one h1`);
    const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
    levels.forEach((level, i) => assert.ok(i === 0 || level <= levels[i - 1] + 1, `${p.slug}: h${level} after h${levels[i - 1]}`));
  }
});

test('every post shows its date, its reading time, its author and its topic', () => {
  for (const p of posts) {
    const html = read(p.address);
    const ok = (re, what) => assert.ok(re.test(html), `${p.slug}: ${what}`);
    ok(/<time datetime="\d{4}-\d\d-\d\dT/, 'a dated <time>');
    ok(/\d+ min read/, 'reading time');
    ok(/class="post__author" href="\/author\/[a-z-]+\/"/, 'author link');
    ok(new RegExp(`class="tag sep-row__bare" href="${topics[p.fm.topic].path}"`), 'topic link');
    ok(/aria-label="About the author"/, 'author box');
    ok(/data-read-next/, 'read next');
  }
  const updated = read('guides/from-spreadsheet-to-work-tool');
  assert.ok(/Updated <time/.test(updated), 'a post changed after publishing says so');
  assert.ok(/class="post__note"/.test(updated), 'and shows what changed');
  assert.ok(/class="post__disclosure"/.test(updated), 'a disclosure line shows first');
});

test('the style guide post holds every part, built', () => {
  const html = read(guide.address);
  const has = (re, what) => assert.ok(re.test(html), what);
  has(/<aside class="takeaways"/, 'key takeaways');
  has(/class="callout callout--card"[^>]*>[\s\S]*?class="callout__icon"/, 'callout card with an icon');
  has(/<a class="button" href="\/contact\/" data-cta data-cta-source="callout:article-style-guide:1"/, 'callout button opens the booking dialog and names itself');
  has(/<div class="steps">\s*<ol>/, 'numbered steps');
  has(/<div class="stats"[^>]*>[\s\S]*?<strong class="stat__num" data-count="120">120<\/strong>/, 'key-number tiles with data-count');
  has(/data-count="1.5" data-decimals="1"/, 'a decimal key number');
  has(/<div class="table-box[^"]*" data-table-box/, 'a table in its box');
  has(/<td class="num">1,000<\/td>/, 'a number column marked for right alignment');
  has(/class="table-box table-box--sticky table-box--stack"|class="table-box table-box--stack"/, 'a stacked table');
  has(/data-label="Where it is written"/, 'stacked cells carry their column heads');
  has(/<figure class="wide">[\s\S]*?<figcaption>/, 'a wide figure with its caption');
  has(/<figure>\s*<p><img[^>]*>\s*<\/p>\s*<figcaption>/, 'a figure with its caption');
  has(/<p class="quote-by">— Jordan Ellis/, 'a quote with its name');
  has(/<figure class="video" data-video-block data-video-id="xxxxxxxxxxx">/, 'the video block');
  has(/<aside class="sources"[^>]*>[\s\S]*?<ol>/, 'the sources box');
  has(/<div class="faq" data-faq>/, 'the FAQ block');
  has(/class="has-link"[^>]*>[^<]*(?:<[^>]*>)*<button type="button" class="h-link" data-copy="https:\/\/www\.example\.com\/guides\/article-style-guide\/#/, 'heading links copy the full address');
  has(/data-toc-link="/, 'the table of contents');
  has(/data-lc-card/, 'the link card');
});

test('the FAQ data is exactly the visible FAQ', () => {
  for (const p of posts.filter((x) => /<details>/.test(x.text))) {
    const html = read(p.address);
    const data = jsonLd(html).find((d) => d['@type'] === 'FAQPage');
    assert.ok(data, `${p.slug}: FAQPage data`);
    const faq = /<div class="faq" data-faq>([\s\S]*?<\/details>)<\/div>/.exec(html)?.[1];
    const visible = [...(faq ?? '').matchAll(/<details>\s*<summary><h3>([\s\S]*?)<\/h3><\/summary>([\s\S]*?)<\/details>/g)].map((m) => ({ question: words(m[1]), answer: words(m[2]) }));
    assert.ok(visible.length >= 2, `${p.slug}: questions shown`);
    assert.deepEqual(
      data.mainEntity.map((q) => ({ question: q.name, answer: q.acceptedAnswer.text })),
      visible,
      `${p.slug}: data and page say the same`,
    );
  }
  const none = read('playbooks/migration-checklist-template');
  assert.ok(!jsonLd(none).some((d) => d['@type'] === 'FAQPage'), 'a post with no FAQ has no FAQ data');
});

test('the video block has no player before a click, and has a play button and chapters', () => {
  for (const p of posts.filter((x) => /class="video"/.test(x.text))) {
    const html = read(p.address);
    assert.ok(!/<iframe/i.test(html), `${p.slug}: no iframe before a click`);
    assert.ok(!/youtube/i.test(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')), `${p.slug}: no address of a video host in the page itself`);
    assert.ok(/<button type="button" class="video__play" data-video-play aria-label="Play video: /.test(html), `${p.slug}: a play button`);
    assert.ok(/<button type="button" class="video__chapter" data-seek="\d+"><time datetime="PT[0-9HMS]+">\d+:\d\d<\/time>/.test(html), `${p.slug}: chapters with time links`);
  }
  // the VideoObject data of a video is checked in article-video.test.mjs (a placeholder address has none)
});

test('every picture in a post has alt text or is marked decorative', () => {
  for (const p of posts) {
    for (const tag of read(p.address).match(/<img[^>]*>/g) ?? []) {
      assert.ok(/\balt(=|\s|>)/.test(tag), `${p.slug}: ${tag.slice(0, 80)}`);
    }
  }
});

test('the blog list, its pages, the topics and the authors are built', () => {
  assert.ok(exists('blog') && exists('blog/page/2'), 'the list has two pages for eight posts');
  assert.ok(!exists('blog/page/3'), 'and no more');
  const first = read('blog');
  assert.equal(count(first, /class="pcard[ "]/g), 6, 'six cards on the first page');
  assert.ok(/rel="next"/.test(first));
  assert.ok(/rel="prev"/.test(read('blog/page/2')));
  for (const t of Object.values(topics)) {
    const html = read(t.path.replace(/^\/|\/$/g, ''));
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.ok(/pcard--lead/.test(html), `${t.path}: a lead post`);
  }
  assert.ok(exists('author') && exists('author/alex-rivera') && exists('author/jordan-ellis'));
  const profile = read('author/alex-rivera');
  assert.ok(/Alex Rivera/.test(profile));
  assert.ok(/rel="me noopener"/.test(profile), 'their profiles elsewhere');
  assert.equal(count(profile, /class="pcard[ "]/g), posts.filter((p) => p.fm.author === 'alex-rivera').length, 'their posts');
});

test("a topic's order puts its named posts first, then newest first", () => {
  const html = read('guides');
  const slugs = [...html.matchAll(/class="pcard[^"]*"[^>]*><a href="\/guides\/([a-z-]+)\//g)].map((m) => m[1]);
  assert.deepEqual(slugs.slice(0, 2), topics.guides.order.slice(0, 2));
  const rest = slugs.slice(2);
  const dates = rest.map((s) => posts.find((p) => p.slug === s).fm.date);
  assert.deepEqual(dates, [...dates].sort().reverse(), 'the rest are newest first');
});

test('the link-card data covers every post, topic and author', () => {
  const data = JSON.parse(fs.readFileSync(path.join(dist, 'link-cards.json'), 'utf8'));
  for (const p of posts) assert.ok(data[`/${p.address}/`], `${p.slug} has a card`);
  for (const t of Object.values(topics)) assert.ok(data[t.path]);
  assert.ok(data['/author/alex-rivera/']);
  for (const card of Object.values(data)) assert.ok(card.t && card.g && /^[pgca]$/.test(card.k));
});

test('no article file builds its own copy button outside the heading and link-card parts', () => {
  // copy buttons live in two places only: the heading links and the link card
  const files = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : files.push(path.join(dir, e.name))));
  walk(path.join(root, 'src/components/article'));
  walk(path.join(root, 'src/lib/article'));
  const allowed = new Set(['LinkCard.astro', 'link-cards.ts', 'parts.ts']);
  for (const f of files.filter((f) => /\.(astro|ts)$/.test(f) && !allowed.has(path.basename(f)))) {
    assert.ok(!/clipboard|data-copy/.test(fs.readFileSync(f, 'utf8')), `${path.relative(root, f)} talks to the clipboard`);
  }
});
