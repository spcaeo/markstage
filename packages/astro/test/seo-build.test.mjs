// One real Astro build of test/fixtures/seo-site (one build for every check, since builds in the same folder must not overlap):
//   - `<Head>` from @markstage/astro/seo draws each page's head from the entry's fields and the head settings file, and the
//     head kit that runs after it leaves it alone;
//   - sitemap.xml and robots.txt (head.json with both on): the pages the kit calls indexable and nothing else, the sitemap link
//     in every head;
//   - the built-in redirects store (`redirects: {nginx: true}`, src/site/redirects.json): `_redirects` with chains followed, a
//     page at each old path, redirects.nginx, a page the site built itself kept, a loop left out.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { normalizeConfig } from '../src/config.mjs';
import { buildRedirects, loadRedirectStore } from '../src/head/redirects.mjs';
import { buildSite } from './build-site.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/seo-site');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-seo-build-'));
const out = path.join(tmp, 'out');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const page = (rel) => fs.readFileSync(path.join(out, rel), 'utf8');
const SITE = 'https://www.example.com';
const read = page;
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const content = (html, attr, name) => new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`).exec(html)?.[1];
const graph = (html) => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1])['@graph'];

before(async () => {
  await buildSite({ root, outDir: out, logLevel: 'error', cacheDir: path.join(tmp, 'cache') });
}, { timeout: 180_000 });

test('the home page: the search title with no site name after the home page’s own, the card’s picture from public/uploads, the site’s defaults', () => {
  const html = page('index.html');
  assert.match(html, /<title>Example Co: plan and ship<\/title>/);
  assert.equal(content(html, 'name', 'description'), 'We plan and ship.');
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.example\.com\/">/);
  assert.equal(content(html, 'property', 'og:image'), `${SITE}/uploads/home.png`);
  assert.equal(content(html, 'name', 'twitter:site'), '@exampleco');
  assert.equal(content(html, 'property', 'og:site_name'), 'Example Co');
  assert.match(html, /<link rel="icon" href="https:\/\/www\.example\.com\/favicon\.svg">/);
  const org = graph(html).find((n) => n['@type'] === 'Organization');
  assert.deepEqual([org.name, org.logo.url, org.sameAs], ['Example Co', `${SITE}/logo.png`, ['https://x.com/exampleco']]);
});

test('a noindex page: its robots line, no hreflang, the card’s own title, a breadcrumb and an FAQ from its section', () => {
  const html = page('about/index.html');
  assert.equal(content(html, 'name', 'robots'), 'noindex, follow');
  assert.equal(content(html, 'property', 'og:title'), 'Meet Example Co');
  assert.match(html, /<title>About us \| Example Co<\/title>/);
  const g = graph(html);
  assert.equal(g.find((n) => n['@type'] === 'FAQPage').mainEntity[0].acceptedAnswer.text, 'A small team.');
  assert.deepEqual(g.find((n) => n['@type'] === 'BreadcrumbList').itemListElement.map((i) => i.name), ['Home', 'About us']);
});

test('a post: the article’s structured data is built from its fields, and its headline is its title', () => {
  const html = page('blog/hello/index.html');
  assert.match(html, /<title>Hello world, the first post \| Example Co<\/title>/);
  assert.equal(content(html, 'property', 'og:type'), 'article');
  assert.equal(content(html, 'property', 'og:image'), `${SITE}/uploads/2026/cover.jpg`);
  assert.equal(content(html, 'property', 'article:published_time'), '2026-11-03T00:00:00.000Z');
  const post = graph(html).find((n) => n['@type'] === 'BlogPosting');
  assert.equal(post.headline, 'Hello world, the first post');
  assert.equal(post.articleSection, 'News');
  assert.equal(post.image.url, `${SITE}/uploads/2026/cover.jpg`);
  assert.deepEqual(post.mainEntityOfPage, { '@id': `${SITE}/blog/hello/#webpage` });
});

test('the graph of every built page: one node per @id, and every bare {"@id"} reference points at a node in it', () => {
  for (const file of ['index.html', 'about/index.html', 'blog/hello/index.html']) {
    const g = graph(page(file));
    const ids = g.map((n) => n['@id']).filter(Boolean);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], `${file}: an @id is used by two nodes`);
    const refs = [];
    const walk = (v, top) => {
      if (Array.isArray(v)) return v.forEach((x) => walk(x));
      if (!v || typeof v !== 'object') return;
      const keys = Object.keys(v);
      if (!top && keys.length === 1 && keys[0] === '@id') refs.push(v['@id']);
      else if (!top && v['@type'] === 'WebPage') assert.fail(`${file}: a WebPage inside another node; refer to ${'#'}webpage instead`);
      for (const k of keys) walk(v[k]);
    };
    for (const n of g) walk(n, true);
    for (const r of refs) assert.ok(ids.includes(r), `${file}: ${r} is referred to but is not in the graph`);
  }
});

test('the 404 page says noindex, and the head kit’s own links and the head are both there', () => {
  const html = page('404.html');
  assert.equal(content(html, 'name', 'robots'), 'noindex');
  assert.match(html, /<title>Page not found \| Example Co<\/title>/);
  // the kit's Markdown copy link is written into the head of an indexed page, beside <Head>'s tags
  assert.match(page('index.html'), /<link [^>]*type="text\/markdown"[^>]*data-markstage-head/);
});

test('the sitemap lists the home page and the post, and leaves out the noindex page and the 404 page', () => {
  const xml = read('sitemap.xml');
  assert.deepEqual(locs(xml), [`${SITE}/`, `${SITE}/blog/hello/`]);
  assert.match(xml, /<loc>https:\/\/www\.example\.com\/blog\/hello\/<\/loc><lastmod>2026-11-03T00:00:00\.000Z<\/lastmod>/, 'the post’s own date');
  assert.doesNotMatch(xml, /about|404/);
  assert.match(xml, /xmlns:image=/);
});

test('with pictures on, a page’s share picture is listed under it', () => {
  const xml = read('sitemap.xml');
  assert.match(xml, new RegExp(`<loc>${SITE}/</loc>[^]*?<image:loc>${SITE}/uploads/home.png</image:loc>`));
});

test('robots.txt keeps the disallowed path out, names the AI crawler and ends with the sitemap', () => {
  assert.equal(read('robots.txt'), `User-agent: *\nDisallow: /private/\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
});

test('every page’s head links the sitemap once', () => {
  for (const f of ['index.html', 'about/index.html', 'blog/hello/index.html']) {
    const links = read(f).match(/<link rel="sitemap"[^>]*>/g) ?? [];
    assert.equal(links.length, 1, f);
    assert.match(links[0], /href="https:\/\/www\.example\.com\/sitemap\.xml"[^>]*data-markstage-head/);
  }
});

test('_redirects: the chain /older/ → /old-post/ → /blog/hello/ is written as one hop; a file and an old id keep their own form', () => {
  const text = read('_redirects');
  assert.match(text, /^\/old-post\/\s+\/blog\/hello\/ 301$/m);
  assert.match(text, /^\/old-post\s+\/blog\/hello\/ 301$/m, 'both slash forms');
  assert.match(text, /^\/older\/\s+\/blog\/hello\/ 301$/m, 'followed to the end');
  assert.match(text, /^\/moved\.html\s+https:\/\/other\.example\/x 302$/m);
  assert.match(text, /^\/ p=5\s+\/blog\/hello\/ 301$/m);
  assert.doesNotMatch(text, /loop-/, 'a loop is left out');
});

test('a redirect page at each old path: a refresh, a canonical link to the new address; a page the site built itself is kept', () => {
  const page = read('old-post/index.html');
  assert.match(page, /<meta http-equiv="refresh" content="0; url=https:\/\/www\.example\.com\/blog\/hello\/">/);
  assert.match(page, new RegExp(`<link rel="canonical" href="${SITE}/blog/hello/">`));
  assert.match(read('older/index.html'), /url=https:\/\/www\.example\.com\/blog\/hello\//);
  assert.match(read('about/index.html'), /<h1>About us<\/h1>/, 'the site’s own page is never written over');
  assert.ok(!fs.existsSync(path.join(out, 'loop-a')));
  assert.ok(!fs.existsSync(path.join(out, 'moved.html/index.html')), 'a file path gets no page');
});

test('redirects.nginx: the new address and the status are two maps keyed on the request', () => {
  const text = read('redirects.nginx');
  assert.match(text, /map \$request_uri \$ms_redirect_to \{\n  default "";/);
  assert.match(text, /"~\^\/old-post\/\?\(\\\\\?\.\*\)\?\$" "\/blog\/hello\/";/);
  assert.match(text, /map \$request_uri \$ms_redirect_code \{\n  default 301;\n  "~\^\/moved\\\\\.html\(\\\\\?\.\*\)\?\$" 302;/);
});

test('a store with a mistake stops the build, naming it; a missing file is an empty store', () => {
  const cfg = normalizeConfig({ siteName: 'T', siteUrl: SITE, redirects: true, collections: [] }, tmp);
  assert.deepEqual(loadRedirectStore(cfg).redirects, []);
  fs.mkdirSync(path.join(tmp, 'src/site'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src/site/redirects.json'), JSON.stringify({ redirects: [{ from: 'x', to: '/y/' }, { from: '/a/', to: '/b/', status: 200 }] }));
  assert.throws(() => buildRedirects({ cfg, outDir: out }), /src\/site\/redirects\.json has 2 problems:\n  Redirect 1 \(x\): Start with one \/[^]*status is one of/);
});
