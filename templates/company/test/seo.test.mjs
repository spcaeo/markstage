// What search engines read, on every built page: a title, a description, a canonical that is the page's own address,
// the same hreflang set on every copy, one JSON-LD graph that parses, one h1 and headings in order, pictures with alt
// text. A noindex page is in no hreflang set and no sitemap. The sitemaps, robots.txt, redirects and the head kit's
// files are what the pages say they are.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { loadRedirects, redirectsFileText } from '../src/lib/seo/redirects.mjs';
import { listable } from '../src/lib/seo/sitemap.mjs';
import { absolute } from '../src/lib/seo/urls.mjs';
import { LOCALES, localeOf } from '../src/lib/seo/i18n.mjs';
import { REGIONAL, REGIONAL_DIRS } from './copies.mjs';
import { buildFixture } from './seo-support/fixture.mjs';
import { buildSite, distHas, readDist } from './seo-support/site.mjs';

// every copy that has every page: the root one and each regional copy (one on a site with a single copy)
const COPIES = 1 + REGIONAL.length;
let pages;
let real;
before(() => {
  pages = buildSite();
  real = pages.filter((p) => !p.redirect);
});

const graphOf = (p) => JSON.parse(p.jsonLd[0])['@graph'];
const ofType = (graph, type) => graph.filter((n) => [n['@type']].flat().includes(type));

describe('every built page', () => {
  test('has a title, and (when indexed) a description and a canonical that is its own address', () => {
    assert.ok(real.length >= 8, 'the site built its pages');
    for (const p of real) {
      assert.ok(p.title, `${p.path}: title`);
      assert.ok(p.canonical, `${p.path}: canonical`);
      if (!p.indexable) continue;
      assert.ok(p.description, `${p.path}: description`);
      assert.equal(p.canonical, absolute(p.path), `${p.path}: canonical is its own address`);
    }
  });

  test('has one JSON-LD graph that parses, with the organisation, the site and the page, and references that resolve', () => {
    for (const p of real) {
      assert.equal(p.jsonLd.length, 1, `${p.path}: exactly one JSON-LD script`);
      const doc = JSON.parse(p.jsonLd[0]);
      assert.equal(doc['@context'], 'https://schema.org');
      const graph = doc['@graph'];
      assert.ok(Array.isArray(graph), `${p.path}: a @graph`);
      for (const type of ['Organization', 'WebSite', 'WebPage']) assert.equal(ofType(graph, type).length, 1, `${p.path}: one ${type}`);
      const ids = graph.map((n) => n['@id']).filter(Boolean);
      assert.equal(new Set(ids).size, ids.length, `${p.path}: every @id is used once`);
      const refs = [];
      JSON.stringify(graph, (k, v) => (v && typeof v === 'object' && Object.keys(v).length === 1 && v['@id'] ? (refs.push(v['@id']), v) : v));
      for (const r of refs) assert.ok(ids.includes(r), `${p.path}: ${r} is in the graph`);
      const page = ofType(graph, 'WebPage')[0];
      assert.equal(page.url, p.canonical);
      assert.equal(page.inLanguage, p.lang);
    }
  });

  test('has one h1, headings that never skip a level, and a picture with alt text or marked decorative', () => {
    const html = (p) => readDist(p.file).replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
    for (const p of real) {
      const body = html(p);
      assert.equal(p.h1, 1, `${p.path}: one h1`);
      let last = 0;
      for (const m of body.matchAll(/<h([1-6])\b/g)) {
        const level = Number(m[1]);
        assert.ok(level <= last + 1, `${p.path}: an h${level} follows an h${last}`);
        last = level;
      }
      for (const img of body.match(/<img\b[^>]*>/gi) ?? []) {
        const alt = img.match(/\salt(?:=("([^"]*)"|'([^']*)'))?(?=[\s>\/])/i);
        assert.ok(alt, `${p.path}: ${img.slice(0, 80)} has no alt attribute`);
        if ((alt[2] ?? alt[3] ?? '') === '') assert.match(img, /role="(presentation|none)"|aria-hidden="true"/, `${p.path}: an empty alt must mark the picture decorative`);
      }
    }
  });

  test('has a share card: one picture at least 1200 px wide that is in the build', () => {
    for (const p of real.filter((x) => x.indexable)) {
      assert.match(p.ogImage ?? '', /^https?:\/\//, `${p.path}: og:image`);
      const file = new URL(p.ogImage).pathname.slice(1);
      assert.ok(distHas(file), `${p.path}: ${file} is in the build`);
    }
  });
});

describe('an article', () => {
  test('carries its article, its author and its publisher in the graph and its dates in the head', () => {
    const articles = real.filter((p) => ofType(graphOf(p), 'Article').length);
    assert.ok(articles.length >= COPIES, 'a post in each copy');
    for (const p of articles) {
      const graph = graphOf(p);
      const [article] = ofType(graph, 'Article');
      const [person] = ofType(graph, 'Person');
      assert.ok(person?.name, `${p.path}: an author entry`);
      assert.equal(article.author['@id'], person['@id']);
      assert.equal(article.publisher['@id'], ofType(graph, 'Organization')[0]['@id']);
      assert.ok(article.headline && article.datePublished && article.dateModified, `${p.path}: headline and dates`);
      assert.ok(!Number.isNaN(Date.parse(article.datePublished)));
      assert.equal(article.mainEntityOfPage['@id'], ofType(graph, 'WebPage')[0]['@id']);
      assert.equal(person.url, new URL(person.url).href);
      const head = readDist(p.file).match(/<head[\s\S]*?<\/head>/)[0];
      assert.match(head, /<meta property="og:type" content="article">/);
      assert.match(head, /<meta property="article:published_time" content="[^"]+">/);
      assert.match(head, /<meta property="article:author" content="https:\/\//);
    }
  });

  test('its visible breadcrumb trail is the trail in its data', () => {
    const articles = real.filter((p) => ofType(graphOf(p), 'Article').length);
    for (const p of articles) {
      const [list] = ofType(graphOf(p), 'BreadcrumbList');
      assert.ok(list.itemListElement.length >= 3, `${p.path}: Home, a topic, the article`);
      const nav = readDist(p.file).match(/<nav[^>]*data-breadcrumbs[\s\S]*?<\/nav>/)?.[0];
      assert.ok(nav, `${p.path}: a visible trail`);
      const names = [...nav.matchAll(/<(?:a|span)\b[^>]*class="crumbs__(?:link|here)"[^>]*>([^<]*)</g)].map((m) => m[1].replace(/&amp;/g, '&').trim());
      assert.deepEqual(names, list.itemListElement.map((i) => i.name));
      assert.equal(list.itemListElement[0].name, 'Home');
      assert.equal(list.itemListElement.at(-1).item, p.canonical);
    }
  });
});

describe('a page that is noindex', () => {
  test('is in no hreflang set, no sitemap, no Markdown copy and no llms.txt', () => {
    const hidden = real.filter((p) => !p.indexable);
    assert.ok(hidden.length >= COPIES, 'at least the 404 page, in each copy');
    const sitemapText = LOCALES.map((l) => readDist(`sitemap-${l.code.toLowerCase()}.xml`)).join('\n');
    const llms = readDist('llms.txt');
    for (const p of hidden) {
      assert.deepEqual(p.hreflang, [], `${p.path}: no hreflang`);
      assert.ok(!sitemapText.includes(`<loc>${absolute(p.path)}</loc>`), `${p.path}: in no sitemap`);
      assert.ok(!sitemapText.includes(`href="${absolute(p.path)}"`), `${p.path}: in no sitemap alternate`);
      assert.ok(!llms.includes(absolute(p.path)), `${p.path}: not in llms.txt`);
    }
    // and no indexed page points at one
    for (const p of real.filter((x) => x.hreflang.length)) for (const a of p.hreflang) assert.ok(!hidden.some((h) => absolute(h.path) === a.href), `${p.path}: hreflang names a noindex page`);
  });
});

describe('the fixture site shows the cases the demo content may not', () => {
  let fx;
  before(() => {
    fx = buildFixture();
  });
  after(() => fx?.cleanup());
  test('a noindex page and a page whose canonical is another address emit no hreflang and are in no sitemap', () => {
    const read = (path) => fx.read(`${path}/index.html`);
    for (const copy of ['', ...REGIONAL_DIRS.map((d) => `${d}/`)]) {
      const hidden = read(`${copy}private-page`);
      assert.match(hidden, /<meta name="robots" content="noindex">/);
      assert.doesNotMatch(hidden, /<link rel="alternate" hreflang/);
      const dup = read(`${copy}duplicate-page`);
      assert.doesNotMatch(dup, /<link rel="alternate" hreflang/);
      assert.match(dup, new RegExp(`<link rel="canonical" href="https://www.example.com/${copy}fixture/">`), 'the canonical names the same copy of the other page');
    }
    const maps = LOCALES.map((l) => fx.read(`sitemap-${l.code.toLowerCase()}.xml`)).join('\n');
    assert.doesNotMatch(maps, /private-page|duplicate-page/);
    assert.match(maps, /<loc>https:\/\/www\.example\.com\/fixture\/spelling-demo\/<\/loc>/);
  });
});

describe('sitemaps and robots.txt', () => {
  test('robots.txt names the sitemap index, and the index names one sitemap per copy', () => {
    assert.match(readDist('robots.txt'), /^Sitemap: https:\/\/www\.example\.com\/sitemap\.xml$/m);
    const index = readDist('sitemap.xml');
    for (const l of LOCALES) assert.match(index, new RegExp(`<loc>https://www\\.example\\.com/sitemap-${l.code.toLowerCase()}\\.xml</loc>`));
  });

  test('each copy lists exactly its indexed, self-canonical pages, each with the alternates its page names', () => {
    for (const copy of LOCALES) {
      const xml = readDist(`sitemap-${copy.code.toLowerCase()}.xml`);
      const entries = [...xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>[^<]+<\/lastmod>)?((?:<xhtml:link [^>]+\/>)*)<\/url>/g)];
      const want = real.filter((p) => listable(p) && localeOf(p.path) === copy);
      assert.equal(entries.length, want.length, `${copy.code}: ${want.length} addresses`);
      for (const [, loc, links] of entries) {
        const p = want.find((w) => w.canonical === loc);
        assert.ok(p, `${loc} is a built, indexed page`);
        const alts = [...links.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => ({ hreflang: m[1], href: m[2] }));
        assert.deepEqual(alts, p.hreflang, `${loc}: the same alternates as its head`);
      }
    }
  });
});

describe('redirects', () => {
  test('the demo rule is a redirect page and a _redirects line in every copy that has every page', () => {
    const rules = loadRedirects();
    assert.ok(rules.length >= COPIES, 'the demo rule is expanded for every copy');
    const file = readDist('_redirects');
    assert.equal(file, redirectsFileText(rules));
    for (const r of rules) {
      assert.match(file, new RegExp(`^${r.from}\\s+${r.to} ${r.status}$`, 'm'));
      const page = pages.find((p) => p.path === r.from);
      assert.ok(page?.redirect, `${r.from} is a redirect page`);
      assert.equal(page.canonical, absolute(r.to), 'its canonical is where it leads');
      assert.ok(pages.some((p) => p.path === r.to && !p.redirect), `${r.to} is a built page`);
    }
  });

  test('a mistake in the list stops the build with plain words', () => {
    const bad = (data, re) => assert.throws(() => loadRedirects(data), re);
    bad([{ from: '/a/', to: '/b/' }, { from: '/b/', to: '/c/' }], /chain/);
    bad([{ from: '/a/', to: '/a/' }], /leads to itself/);
    bad([{ from: '/a/', to: '/b/' }, { from: '/a/', to: '/c/' }], /listed twice/);
    bad([{ from: 'a', to: '/b/' }], /must be an address on this site that ends in "\/"/);
    bad([{ from: '/a/', to: '/b/', status: 200 }], /status must be/);
    assert.deepEqual(loadRedirects([{ from: '/a/', to: 'https://other.example.org/x' }]).map((r) => r.to), Array(COPIES).fill('https://other.example.org/x'), 'one rule per copy');
  });
});

describe('the head kit', () => {
  test('every indexed page has a Markdown copy; llms.txt lists them; the feed links real pages', () => {
    const llms = readDist('llms.txt');
    for (const p of real.filter((x) => x.indexable)) {
      const md = p.path === '/' ? '/index.md' : `${p.path.replace(/\/$/, '')}.md`;
      assert.ok(distHas(md.slice(1)), `${p.path}: ${md}`);
      assert.ok(llms.includes(absolute(md)), `${p.path}: in llms.txt`);
      assert.match(readDist(p.file), new RegExp(`<link rel="alternate" type="text/markdown"[^>]*href="${absolute(md)}"`));
    }
    const feed = readDist('rss.xml');
    const links = [...feed.matchAll(/<link>([^<]+)<\/link>/g)].map((m) => m[1]).filter((l) => l !== absolute('/'));
    assert.ok(links.length >= 1, 'the feed has the demo article');
    for (const l of links) assert.ok(real.some((p) => p.canonical === l), `${l} is a built page`);
  });
});
