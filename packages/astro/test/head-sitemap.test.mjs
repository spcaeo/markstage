// sitemap.xml (src/head/sitemap.mjs): the pages the head kit lists, with lastmod from their own date, hreflang only for
// sets that point back, pictures when asked, and an index past 50,000 addresses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alternatesOf, isListed, sitemapFiles } from '../src/head/sitemap.mjs';

const SITE = 'https://www.example.com';
const page = (path, over = {}) => ({ path, canonical: `${SITE}${encodeURI(path)}`, listed: true, modified: null, images: [], ...over });

test('a page is listed when it is indexed and its own canonical; not when its canonical is another address', () => {
  assert.equal(isListed(page('/a/'), SITE), true);
  assert.equal(isListed(page('/a/', { listed: false }), SITE), false, 'noindex, the 404 page, a redirect page');
  assert.equal(isListed(page('/a/', { canonical: `${SITE}/b/` }), SITE), false);
  assert.equal(isListed(page('/café/'), SITE), true, 'a decoded path, an encoded URL');
});

test('the file lists the pages in path order, home first, with lastmod only where the page has a date', () => {
  const [f] = sitemapFiles([page('/zeta/'), page('/'), page('/alpha/', { modified: '2026-11-03T10:00:00Z' }), page('/hidden/', { listed: false })], { siteUrl: SITE });
  assert.equal(f.path, '/sitemap.xml');
  assert.deepEqual([...f.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), [`${SITE}/`, `${SITE}/alpha/`, `${SITE}/zeta/`]);
  assert.match(f.text, /<loc>https:\/\/www\.example\.com\/alpha\/<\/loc><lastmod>2026-11-03T10:00:00\.000Z<\/lastmod>/);
  assert.equal((f.text.match(/<lastmod>/g) ?? []).length, 1, 'no invented dates');
  assert.match(f.text, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset /);
  assert.doesNotMatch(f.text, /xmlns:image/);
});

test('lastmod reads a date with no zone as UTC (or MARKSTAGE_TIME_ZONE), never the machine’s zone', () => {
  const was = process.env.MARKSTAGE_TIME_ZONE;
  const lastmod = () => /<lastmod>([^<]+)<\/lastmod>/.exec(sitemapFiles([page('/a/', { modified: '2026-10-19T21:50:29' })], { siteUrl: SITE })[0].text)[1];
  try {
    delete process.env.MARKSTAGE_TIME_ZONE;
    assert.equal(lastmod(), '2026-10-19T21:50:29.000Z');
    process.env.MARKSTAGE_TIME_ZONE = 'Asia/Kolkata';
    assert.equal(lastmod(), '2026-10-19T16:20:29.000Z');
  } finally {
    if (was === undefined) delete process.env.MARKSTAGE_TIME_ZONE;
    else process.env.MARKSTAGE_TIME_ZONE = was;
  }
});

test('an address with letters outside ASCII is written encoded, and & < > are escaped', () => {
  const [f] = sitemapFiles([page('/café/'), page('/a&b/')], { siteUrl: SITE });
  assert.match(f.text, /<loc>https:\/\/www\.example\.com\/caf%C3%A9\/<\/loc>/);
  assert.match(f.text, /<loc>https:\/\/www\.example\.com\/a&amp;b\/<\/loc>/);
});

const en = page('/about/');
const fr = page('/fr/a-propos/');
const set = [
  { hreflang: 'en', href: `${SITE}/about/` },
  { hreflang: 'fr', href: `${SITE}/fr/a-propos/` },
  { hreflang: 'x-default', href: `${SITE}/about/` },
];

test('hreflang: a set whose every page is listed and points back is written on each member, with x-default', () => {
  const [f] = sitemapFiles([en, fr], { siteUrl: SITE, alt: () => set });
  assert.equal((f.text.match(/<xhtml:link /g) ?? []).length, 6, 'three links on each of the two pages');
  assert.match(f.text, /<xhtml:link rel="alternate" hreflang="x-default" href="https:\/\/www\.example\.com\/about\/"\/>/);
});

test('hreflang: a set naming a page that is not listed, or one that does not list the page back, is left out', () => {
  const noindexFr = { ...fr, listed: false };
  assert.deepEqual([...alternatesOf([en], SITE, () => set).values()], [[]], 'the French page is not listed');
  const [f] = sitemapFiles([en, noindexFr], { siteUrl: SITE, alt: () => set });
  assert.doesNotMatch(f.text, /xhtml:link/);
  // one-sided: the French page's own head names no set
  const one = alternatesOf([en, fr], SITE, (p) => (p === en ? set : []));
  assert.deepEqual([...one.values()], [[], []]);
  // a set that leaves the page itself out is no set
  const [g] = sitemapFiles([en, fr], { siteUrl: SITE, alt: () => set.slice(1, 2) });
  assert.doesNotMatch(g.text, /xhtml:link/);
});

test('pictures are listed only when asked: the page’s own, once each', () => {
  const p = page('/a/', { images: [`${SITE}/img/one.jpg`, `${SITE}/img/one.jpg`, `${SITE}/img/two.png`] });
  assert.doesNotMatch(sitemapFiles([p], { siteUrl: SITE })[0].text, /image:image/);
  const [f] = sitemapFiles([p], { siteUrl: SITE, images: true });
  assert.match(f.text, /xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1"/);
  assert.deepEqual([...f.text.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map((m) => m[1]), [`${SITE}/img/one.jpg`, `${SITE}/img/two.png`]);
});

test('past 50,000 addresses the files are split under an index', () => {
  const many = Array.from({ length: 50_001 }, (_, i) => page(`/p${String(i).padStart(5, '0')}/`));
  const files = sitemapFiles(many, { siteUrl: SITE });
  assert.deepEqual(files.map((f) => f.path), ['/sitemap.xml', '/sitemap-1.xml', '/sitemap-2.xml']);
  assert.match(files[0].text, /<sitemapindex /);
  assert.match(files[0].text, /<loc>https:\/\/www\.example\.com\/sitemap-2\.xml<\/loc>/);
  assert.equal(files[1].count, 50_000);
  assert.equal(files[2].count, 1);
});
