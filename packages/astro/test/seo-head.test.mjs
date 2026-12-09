// The head component's model (src/seo/): what a page's head says, built from the entry's fields, the collection's
// seo / social / schema settings and the head settings file. On a throwaway site: an article with its structured data
// mapped from the fields (the headline follows the visible title), a landing page of sections (an FAQ makes its own
// node), a page of a second language, a noindex page and a page with no entry.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { normalizeConfig } from '../src/config.mjs';
import { headFor, headHtml } from '../src/seo/index.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'markstage-seo-')));
let cfg;
const SITE = 'https://www.example.com';

before(() => {
  fs.mkdirSync(path.join(root, 'src/site'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src/content/authors'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'src/site/head.json'),
    JSON.stringify({
      social: { siteName: 'Example Co', locale: 'en-US', twitterSite: '@exampleco', image: '/share.png', icons: { favicon: '/favicon.svg', appleTouchIcon: '/touch.png' } },
      organization: { name: 'Example Co', logo: '/logo.png', email: 'hello@example.com', country: 'CA', sameAs: ['https://x.com/exampleco'] },
    }),
  );
  fs.writeFileSync(path.join(root, 'src/content/authors/sam.json'), JSON.stringify({ id: 'sam', name: 'Sam Example', designation: 'Editor' }));
  cfg = normalizeConfig(
    {
      siteName: 'Example',
      siteUrl: SITE,
      head: { file: 'src/site/head.json' },
      locales: [
        { code: 'en-US', prefix: '', label: 'English', default: true },
        { code: 'fr-CA', prefix: '/fr', label: 'Français' },
      ],
      xDefault: 'en-US',
      hreflang: { robots: 'seo.robots', canonical: 'seo.canonical' },
      authors: { dir: 'src/content/authors', url: '/author/{slug}/', collections: ['posts'], fields: { name: 'name', role: 'designation' } },
      collections: [
        {
          id: 'posts',
          format: 'md',
          dir: 'src/content/posts',
          url: '/blog/{id}/',
          fields: { excerpt: 'description', tags: 'tags', date: 'date', modified: 'modified', author: 'author' },
          settings: [
            { type: 'image', key: 'cover.src', alt: 'cover.alt', label: 'Cover' },
            { type: 'seo', title: 'seo.title', description: 'seo.description' },
            { type: 'social', title: 'seo.ogTitle', description: 'seo.ogDescription', image: 'seo.ogImage' },
          ],
          schema: { type: 'BlogPosting', image: 'cover.src', datePublished: 'date', dateModified: 'modified', author: 'author', articleSection: 'category', keywords: 'tags' },
        },
        { id: 'pages', format: 'json', dir: 'src/content/pages', url: '{uri}', fields: { url: 'uri' }, settings: [{ type: 'seo', title: 'seo.title', description: 'seo.description' }, { type: 'social', title: 'seo.ogTitle', description: 'seo.ogDescription', image: 'seo.ogImage' }] },
      ],
    },
    root,
  );
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

const tag = (model, name, by = 'name') => model.tags.find((t) => t.attrs[by] === name)?.attrs.content;
const rel = (model, r) => model.tags.filter((t) => t.attrs.rel === r).map((t) => t.attrs);
const node = (model, type) => model.graph['@graph'].find((n) => n['@type'] === type);

const POST = {
  id: 'hello',
  data: { title: 'Hello, world', description: 'A first post.', date: '2026-11-03', modified: '2026-11-05T09:00:00Z', author: 'sam', category: 'News', tags: ['astro', 'cms'], cover: { src: '2026/11/cover.jpg', alt: 'A desk' }, seo: { title: 'Hello world: a first post', ogDescription: 'Shared words.' } },
};

test('an article: title, description, canonical, Open Graph, Twitter and article tags come from its fields and the site defaults', () => {
  const m = headFor(cfg, { collection: 'posts', entry: POST });
  assert.equal(m.title, 'Hello world: a first post | Example Co', 'the search title, the site’s name after it (the head settings’ name wins)');
  assert.equal(tag(m, 'description'), 'A first post.', 'the excerpt while seo.description is empty');
  assert.equal(tag(m, 'robots'), 'index, follow, max-image-preview:large');
  assert.deepEqual(rel(m, 'canonical'), [{ rel: 'canonical', href: `${SITE}/blog/hello/` }]);
  assert.equal(tag(m, 'og:title', 'property'), 'Hello world: a first post', 'the card title falls back to the search title');
  assert.equal(tag(m, 'og:description', 'property'), 'Shared words.', 'the card’s own description');
  assert.equal(tag(m, 'og:type', 'property'), 'article');
  assert.equal(tag(m, 'og:image', 'property'), `${SITE}/share.png`, 'the cover is a path under src/assets, which the site cannot serve: the default share picture is used');
  assert.equal(tag(m, 'og:image:alt', 'property'), 'A desk');
  assert.equal(tag(m, 'og:site_name', 'property'), 'Example Co');
  assert.equal(tag(m, 'og:locale', 'property'), 'en_US');
  assert.equal(tag(m, 'og:locale:alternate', 'property'), 'fr_CA');
  assert.equal(tag(m, 'article:published_time', 'property'), '2026-11-03T00:00:00.000Z');
  assert.equal(tag(m, 'article:modified_time', 'property'), '2026-11-05T09:00:00.000Z');
  assert.equal(tag(m, 'article:author', 'property'), `${SITE}/author/sam/`);
  assert.deepEqual(m.tags.filter((t) => t.attrs.property === 'article:tag').map((t) => t.attrs.content), ['astro', 'cms']);
  assert.equal(tag(m, 'twitter:card'), 'summary_large_image');
  assert.equal(tag(m, 'twitter:site'), '@exampleco');
  assert.equal(tag(m, 'twitter:image'), tag(m, 'og:image', 'property'));
  assert.deepEqual(rel(m, 'icon'), [{ rel: 'icon', href: `${SITE}/favicon.svg` }]);
  assert.deepEqual(rel(m, 'apple-touch-icon'), [{ rel: 'apple-touch-icon', href: `${SITE}/touch.png` }]);
});

test('iconUrls "relative" writes the favicon and the home-screen icon as site paths; canonical, og:image and the graph stay absolute', () => {
  const file = path.join(root, 'src/site/head-relative.json');
  fs.writeFileSync(file, JSON.stringify({ social: { siteName: 'Example Co', image: '/share.png', iconUrls: 'relative', icons: { favicon: '/favicon.svg', appleTouchIcon: `${SITE}/touch.png?v=2` } } }));
  const other = normalizeConfig({ siteName: 'Example', siteUrl: SITE, head: { file: 'src/site/head-relative.json' }, collections: [] }, root);
  const m = headFor(other, { path: '/about/', title: 'About' });
  assert.deepEqual(rel(m, 'icon'), [{ rel: 'icon', href: '/favicon.svg' }]);
  assert.deepEqual(rel(m, 'apple-touch-icon'), [{ rel: 'apple-touch-icon', href: '/touch.png?v=2' }], 'an address on the site’s own host is cut to its path');
  assert.deepEqual(rel(m, 'canonical'), [{ rel: 'canonical', href: `${SITE}/about/` }]);
  assert.equal(tag(m, 'og:image', 'property'), `${SITE}/share.png`);
  assert.equal(node(m, 'WebPage').url, `${SITE}/about/`);
  fs.writeFileSync(file, JSON.stringify({ social: { iconUrls: 'relative', icons: { favicon: 'https://cdn.example.net/f.svg' } } }));
  const cdn = headFor(normalizeConfig({ siteName: 'Example', siteUrl: SITE, head: { file: 'src/site/head-relative.json' }, collections: [] }, root), { path: '/', title: 'Home' });
  assert.deepEqual(rel(cdn, 'icon'), [{ rel: 'icon', href: 'https://cdn.example.net/f.svg' }], 'another host stays a full address');
});

test('an article’s structured data is built from the fields: the headline is the page’s title, never a stored copy', () => {
  const m = headFor(cfg, { collection: 'posts', entry: POST, title: 'Hello, world' });
  const a = node(m, 'BlogPosting');
  assert.equal(a.headline, 'Hello, world');
  assert.equal(a.description, 'A first post.');
  assert.equal(a.datePublished, '2026-11-03T00:00:00.000Z');
  assert.equal(a.dateModified, '2026-11-05T09:00:00.000Z');
  assert.equal(a.articleSection, 'News');
  assert.equal(a.keywords, 'astro, cms');
  assert.equal(a.image.url, `${SITE}/share.png`, 'the page’s picture, as the card shows it');
  assert.deepEqual(a.author, { '@id': `${SITE}/author/sam/` }, 'the author file’s Person is linked');
  assert.deepEqual(a.publisher, { '@id': `${SITE}/#organization` });
  const person = node(m, 'Person');
  assert.equal(person.name, 'Sam Example');
  assert.equal(person.jobTitle, 'Editor');
  const org = node(m, 'Organization');
  assert.deepEqual([org.name, org.url, org.logo.url, org.email, org.address.addressCountry, org.sameAs], ['Example Co', `${SITE}/`, `${SITE}/logo.png`, 'hello@example.com', 'CA', ['https://x.com/exampleco']]);
  assert.equal(node(m, 'WebSite').publisher['@id'], org['@id']);
  assert.equal(node(m, 'WebPage')['@id'], `${SITE}/blog/hello/#webpage`);
  // a changed title is a changed headline
  assert.equal(node(headFor(cfg, { collection: 'posts', entry: { ...POST, data: { ...POST.data, title: 'New words', seo: {} } } }), 'BlogPosting').headline, 'New words');
});

test('typeField: one entry of a pages collection is an Article, the rest stay WebPages', () => {
  const m = normalizeConfig(
    {
      siteName: 'Example',
      siteUrl: SITE,
      collections: [{ id: 'pages', format: 'json', dir: 'src/content/pages', url: '{uri}', fields: { url: 'uri', title: 'title' }, schema: { type: 'WebPage', typeField: 'schemaType', datePublished: 'date' } }],
    },
    root,
  );
  const plain = headFor(m, { collection: 'pages', entry: { id: 'about', data: { uri: '/about/', title: 'About', date: '2026-11-03' } } });
  assert.equal(node(plain, 'WebPage').datePublished, '2026-11-03T00:00:00.000Z', 'a page without the field is a WebPage');
  assert.equal(node(plain, 'Article'), undefined);
  assert.equal(tag(plain, 'og:type', 'property'), 'website');
  const list = headFor(m, { collection: 'pages', entry: { id: 'news', data: { uri: '/news/', title: 'News', description: 'All news', date: '2026-11-03', schemaType: 'Article' } } });
  const a = node(list, 'Article');
  assert.equal(a.headline, 'News');
  assert.deepEqual(a.mainEntityOfPage, { '@id': `${SITE}/news/#webpage` });
  assert.deepEqual(a.publisher, { '@id': `${SITE}/#organization` });
  assert.equal(tag(list, 'og:type', 'property'), 'article', 'the card is an article’s too');
  assert.equal(list.graph['@graph'].filter((n) => n['@id'] === `${SITE}/news/#webpage`).length, 1);
  assert.throws(() => headFor(m, { collection: 'pages', entry: { id: 'x', data: { uri: '/x/', title: 'X', schemaType: 'Pizza' } } }), /"Pizza"/);
});

test('a picture under public/ is placed on the site; one given as a full address is kept', () => {
  const pub = normalizeConfig({ siteName: 'P', siteUrl: SITE, media: { dir: 'public/uploads' }, collections: [{ id: 'posts', format: 'md', dir: 'p', url: '/b/{id}/', settings: [{ type: 'image', key: 'cover.src', label: 'Cover' }] }] }, root);
  const m = headFor(pub, { collection: 'posts', entry: { id: 'a', data: { title: 'A', cover: { src: '2026/a.jpg' } } } });
  assert.equal(tag(m, 'og:image', 'property'), `${SITE}/uploads/2026/a.jpg`);
  assert.equal(tag(headFor(pub, { collection: 'posts', entry: { id: 'a', data: { title: 'A' } }, image: 'https://cdn.example.org/x.png' }), 'og:image', 'property'), 'https://cdn.example.org/x.png');
});

test('a language copy: hreflang for every copy and x-default, its own og:locale, the home page of its copy', () => {
  const en = headFor(cfg, { collection: 'posts', entry: POST });
  assert.deepEqual(rel(en, 'alternate').map((a) => [a.hreflang, a.href]), [
    ['en-US', `${SITE}/blog/hello/`],
    ['fr-CA', `${SITE}/fr/blog/hello/`],
    ['x-default', `${SITE}/blog/hello/`],
  ]);
  const fr = headFor(cfg, { collection: 'posts', entry: POST, path: '/fr/blog/hello/' });
  assert.equal(tag(fr, 'og:locale:alternate', 'property'), 'en_US');
  assert.equal(rel(fr, 'alternate').length, 3, 'every copy lists the same set');
  assert.equal(node(fr, 'WebSite').url, `${SITE}/fr/`);
  assert.equal(node(fr, 'WebPage').inLanguage, 'fr-CA');
});

test('a noindex page, or one whose canonical is another page, has no hreflang; robots and canonical come from the fields', () => {
  const hidden = headFor(cfg, { collection: 'posts', entry: { ...POST, data: { ...POST.data, seo: { robots: ['noindex', 'follow'] } } } });
  assert.equal(tag(hidden, 'robots'), 'noindex, follow');
  assert.deepEqual(rel(hidden, 'alternate'), []);
  const moved = headFor(cfg, { collection: 'posts', entry: { ...POST, data: { ...POST.data, seo: { canonical: 'https://elsewhere.example/post/' } } } });
  assert.deepEqual(rel(moved, 'canonical'), [{ rel: 'canonical', href: 'https://elsewhere.example/post/' }]);
  assert.deepEqual(rel(moved, 'alternate'), []);
});

test('a landing page of sections: the card’s own words, the default share picture and an FAQ section’s own structured data', () => {
  const page = { id: 'about', data: { uri: '/about/', title: 'About', seo: { title: 'About us', description: 'Who we are.', ogTitle: '' }, sections: [{ discriminant: 'hero', value: { heading: 'Hi' } }, { discriminant: 'faq', value: { items: [{ question: 'Who?', answer: '<p>Us.</p>' }, { question: 'Why?', answer: 'Because.' }] } }] } };
  const m = headFor(cfg, { collection: 'pages', entry: page, trail: [{ name: 'Home', path: '/' }, { name: 'About', path: '/about/' }] });
  assert.equal(m.title, 'About us | Example Co');
  assert.equal(tag(m, 'og:title', 'property'), 'About us');
  assert.equal(tag(m, 'og:image', 'property'), `${SITE}/share.png`, 'the site’s default share picture');
  assert.equal(tag(m, 'og:type', 'property'), 'website');
  const faq = node(m, 'FAQPage');
  assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), [['Who?', 'Us.'], ['Why?', 'Because.']]);
  assert.deepEqual(node(m, 'BreadcrumbList').itemListElement.map((i) => [i.position, i.name, i.item]), [[1, 'Home', `${SITE}/`], [2, 'About', `${SITE}/about/`]]);
  assert.equal(node(m, 'WebPage').breadcrumb['@id'], `${SITE}/about/#breadcrumb`);
});

test('a section can opt out of structured data with structuredData: false; the key can be renamed', () => {
  const faqs = (extra) => ({ id: 'faqs', data: { uri: '/faqs/', title: 'FAQs', sections: [{ discriminant: 'faq', value: { items: [{ question: 'Who?', answer: 'Us.' }], ...extra } }, { discriminant: 'faq', value: { items: [{ question: 'Where?', answer: 'Here.' }] } }] } });
  const faqNodes = (m) => m.graph['@graph'].filter((n) => n['@type'] === 'FAQPage');
  assert.equal(faqNodes(headFor(cfg, { collection: 'pages', entry: faqs({}) })).length, 2);
  const off = faqNodes(headFor(cfg, { collection: 'pages', entry: faqs({ structuredData: false }) }));
  assert.deepEqual(off.map((n) => n.mainEntity[0].name), ['Where?'], 'only the section that did not opt out');
  // true, "false" and other values do not switch anything off
  assert.equal(faqNodes(headFor(cfg, { collection: 'pages', entry: faqs({ structuredData: 'false' }) })).length, 2);
  // another key, by the site's config (head.structuredDataKey) or by the prop
  const renamed = { ...cfg, head: { ...cfg.head, structuredDataKey: 'noSchema' } };
  assert.equal(faqNodes(headFor(renamed, { collection: 'pages', entry: faqs({ structuredData: false }) })).length, 2, 'the old key does nothing now');
  assert.equal(faqNodes(headFor(renamed, { collection: 'pages', entry: faqs({ noSchema: false }) })).length, 1);
  assert.equal(faqNodes(headFor(cfg, { collection: 'pages', entry: faqs({ hide: false }), structuredDataKey: 'hide' })).length, 1);
});

test('a Service collection: the provider is the site’s Organization, its own area, type and offers come from the fields', () => {
  const c = normalizeConfig(
    {
      siteName: 'Example',
      siteUrl: SITE,
      head: { file: 'src/site/head.json' },
      collections: [{ id: 'services', format: 'md', dir: 'src/content/services', url: '/services/{id}/', fields: { excerpt: 'summary' }, schema: { type: 'Service', serviceType: 'kind', areaServed: 'areas', offers: 'plans' } }],
    },
    root,
  );
  const m = headFor(c, { collection: 'services', entry: { id: 'seo', data: { title: 'SEO', summary: 'We do SEO.', kind: 'Search engine optimisation', areas: ['CA'], plans: [{ name: 'Basic', price: 500, priceCurrency: 'CAD' }] } } });
  const s = node(m, 'Service');
  assert.equal(s['@id'], `${SITE}/services/seo/#service`);
  assert.equal(s.name, 'SEO');
  assert.equal(s.description, 'We do SEO.');
  assert.deepEqual(s.provider, { '@id': `${SITE}/#organization` });
  assert.equal(s.serviceType, 'Search engine optimisation');
  assert.equal(s.areaServed, 'CA', 'one place stays text');
  assert.deepEqual(s.offers, { '@type': 'Offer', name: 'Basic', price: '500', priceCurrency: 'CAD' });
});

test('head.structuredDataKey is checked when the site starts', () => {
  const make = (head) => normalizeConfig({ siteName: 'E', siteUrl: SITE, head, collections: [] }, root);
  assert.equal(make({}).head.structuredDataKey, 'structuredData');
  assert.equal(make({ structuredDataKey: 'noSchema' }).head.structuredDataKey, 'noSchema');
  assert.throws(() => make({ structuredDataKey: 'no schema' }), /structuredDataKey must be a plain key name/);
  assert.throws(() => make({ structuredDataKey: 5 }), /structuredDataKey/);
});

test('JSON-LD text from HTML fields is plain: entities decoded, no-break spaces and tags gone, in an FAQ, a video, a page and an article', () => {
  const page = {
    id: 'faq',
    data: {
      uri: '/faq/',
      title: 'Tom &amp; Jerry',
      seo: { description: '<p>Fish&nbsp;&amp;&nbsp;chips,&nbsp;it&rsquo;s&#160;great &#x2014; really.</p>' },
      sections: [
        { discriminant: 'faq', value: { items: [{ question: 'What&nbsp;is&nbsp;it&#63;', answer: '<p>It&#8217;s a&nbsp;thing &amp; more.</p>\n<p>&quot;Yes&quot;&nbsp;&nbsp;indeed.</p>' }] } },
        { discriminant: 'video', value: { title: 'Intro&nbsp;&mdash; part&nbsp;1', description: 'Rock &amp; Roll<br>basics', poster: '/p.png', uploadDate: '2026-11-03', embedUrl: 'https://www.youtube.com/embed/x' } },
      ],
    },
  };
  const m = headFor(cfg, { collection: 'pages', entry: page });
  const faq = node(m, 'FAQPage');
  assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), [['What is it?', 'It’s a thing & more. "Yes" indeed.']]);
  const video = node(m, 'VideoObject');
  assert.equal(video.name, 'Intro — part 1');
  assert.equal(video.description, 'Rock & Roll basics');
  const web = node(m, 'WebPage');
  assert.equal(web.description, 'Fish & chips, it’s great — really.');
  assert.doesNotMatch(JSON.stringify(m.graph), /&nbsp;|&amp;|&#| |<p>/);
});

test('an article’s headline and description from HTML fields are plain in its structured data', () => {
  const entry = { id: 'h', data: { title: 'Plain title', description: '<p>One&nbsp;two &amp; three</p>', date: '2026-11-03', headline: 'A&nbsp;&ldquo;big&rdquo; day' } };
  const c = normalizeConfig({ siteName: 'E', siteUrl: SITE, collections: [{ id: 'posts', format: 'md', dir: 'src/content/posts', url: '/blog/{id}/', fields: { excerpt: 'description' }, schema: { type: 'BlogPosting', headline: 'headline', description: 'description' } }] }, root);
  const post = node(headFor(c, { collection: 'posts', entry }), 'BlogPosting');
  assert.equal(post.headline, 'A “big” day');
  assert.equal(post.description, 'One two & three');
});

test('no entry: a page given its words; no picture at all gives the small Twitter card; the home page takes no site name after it', () => {
  const bare = normalizeConfig({ siteName: 'Bare', siteUrl: SITE, collections: [] }, root);
  const m = headFor(bare, { path: '/', title: 'Welcome', description: 'Hi.' });
  assert.equal(m.title, 'Welcome');
  assert.equal(tag(m, 'twitter:card'), 'summary');
  assert.equal(tag(m, 'og:image', 'property'), undefined);
  assert.equal(tag(m, 'og:site_name', 'property'), 'Bare');
  assert.equal(node(m, 'Organization').name, 'Bare');
  assert.throws(() => headFor({ ...bare, siteUrl: '' }, { path: '/' }), /needs the site’s address/);
  assert.throws(() => headFor(bare, { collection: 'nope', path: '/' }), /no such collection/);
});

test('the head as text: attributes escaped and the JSON-LD cannot close its tag', () => {
  const m = headFor(cfg, { collection: 'pages', entry: { id: 'x', data: { uri: '/x/', title: 'A "quoted" <title> </script>', seo: { description: 'Tom & Jerry' } } } });
  const html = headHtml(m);
  assert.match(html, /<meta name="description" content="Tom &amp; Jerry">/);
  assert.match(html, /<title>A &quot;quoted&quot; &lt;title&gt; &lt;\/script&gt; \| Example Co<\/title>/);
  assert.doesNotMatch(html.split('<script type="application/ld+json">')[1].split('</script>')[0], /</);
});

// Dates (docs/HEAD-KIT.md "Dates"): a date with no zone is read in MARKSTAGE_TIME_ZONE, else UTC.
async function withZone(zone, fn) {
  const was = process.env.MARKSTAGE_TIME_ZONE;
  if (zone) process.env.MARKSTAGE_TIME_ZONE = zone;
  else delete process.env.MARKSTAGE_TIME_ZONE;
  try {
    return await fn();
  } finally {
    if (was === undefined) delete process.env.MARKSTAGE_TIME_ZONE;
    else process.env.MARKSTAGE_TIME_ZONE = was;
  }
}
const DATED = { id: 'dated', data: { title: 'Dated', date: '2026-10-19T21:50:29', modified: '2026-10-20T08:00:00' } };

test('a date with no zone is UTC on every machine, and MARKSTAGE_TIME_ZONE moves it', async () => {
  await withZone('', () => {
    const m = headFor(cfg, { collection: 'posts', entry: DATED });
    assert.equal(tag(m, 'article:published_time', 'property'), '2026-10-19T21:50:29.000Z');
    assert.equal(tag(m, 'article:modified_time', 'property'), '2026-10-20T08:00:00.000Z');
    assert.equal(node(m, 'WebPage').dateModified, '2026-10-20T08:00:00.000Z');
    assert.equal(node(m, 'BlogPosting').datePublished, '2026-10-19T21:50:29.000Z');
  });
  await withZone('Asia/Kolkata', () => {
    const m = headFor(cfg, { collection: 'posts', entry: DATED });
    assert.equal(tag(m, 'article:published_time', 'property'), '2026-10-19T16:20:29.000Z');
    assert.equal(node(m, 'BlogPosting').datePublished, '2026-10-19T16:20:29.000Z');
    assert.equal(node(m, 'WebPage').dateModified, '2026-10-20T02:30:00.000Z');
  });
});

test('a separate published field: the prop, fields.published, the schema mapping, then fields.date', () => {
  const entry = { id: 'p', data: { title: 'P', date: '2026-01-01', edited: '2026-03-03T00:00:00Z', first: '2026-02-02T00:00:00Z', modified: '2026-04-04T00:00:00Z' } };
  const withCfg = (collection) => normalizeConfig({ siteName: 'E', siteUrl: SITE, collections: [{ id: 'posts', format: 'md', dir: 'src/content/posts', url: '/blog/{id}/', ...collection }] }, root);
  const times = (c, props = {}) => {
    const m = headFor(c, { collection: 'posts', entry, ...props });
    return [tag(m, 'article:published_time', 'property'), tag(m, 'article:modified_time', 'property')];
  };
  const schema = { type: 'BlogPosting', datePublished: 'first', dateModified: 'edited' };
  // the date field and the modified field only
  assert.deepEqual(times(withCfg({ schema: { type: 'BlogPosting' } })), ['2026-01-01T00:00:00.000Z', '2026-04-04T00:00:00.000Z']);
  // the schema mapping names the published and modified fields
  assert.deepEqual(times(withCfg({ schema })), ['2026-02-02T00:00:00.000Z', '2026-04-04T00:00:00.000Z'], 'fields.modified still comes before the mapping');
  assert.deepEqual(times(withCfg({ schema, fields: { modified: 'nope' } })), ['2026-02-02T00:00:00.000Z', '2026-03-03T00:00:00.000Z']);
  // fields.published beats the mapping; a prop beats everything
  assert.equal(times(withCfg({ schema, fields: { published: 'date', modified: 'nope' } }))[0], '2026-01-01T00:00:00.000Z');
  assert.equal(times(withCfg({ schema, fields: { published: 'date' } }), { published: '2025-05-05T00:00:00Z' })[0], '2025-05-05T00:00:00.000Z');
  // a site whose only date field is `modified`: published_time is the separate published field, modified_time stays the modified one
  const only = withCfg({ schema: { type: 'BlogPosting' }, fields: { date: 'modified', published: 'first' } });
  assert.deepEqual(times(only), ['2026-02-02T00:00:00.000Z', '2026-04-04T00:00:00.000Z']);
});

test('a broken settings file stops the build in plain words', () => {
  fs.writeFileSync(path.join(root, 'src/site/head.json'), JSON.stringify({ social: { twitterCard: 'huge' } }));
  assert.throws(() => headFor(cfg, { path: '/', title: 'x' }), /social\.twitterCard/);
  fs.writeFileSync(path.join(root, 'src/site/head.json'), '{ nope');
  assert.throws(() => headFor(cfg, { path: '/', title: 'x' }), /not valid JSON/);
});

test('a page says what kind of page it is: the one #webpage node takes that type, never a second page node', () => {
  // its own site folder: an earlier test leaves src/site/head.json broken on purpose
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-pagetype-'));
  fs.mkdirSync(path.join(dir, 'src/site'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/site/head.json'), JSON.stringify({ social: { siteName: 'Example Co' }, organization: { name: 'Example Co' } }));
  const cfg = normalizeConfig({ siteName: 'Example', siteUrl: SITE, head: { file: 'src/site/head.json' }, collections: [] }, dir);
  const nodesOf = (m) => m.graph['@graph'].filter((n) => String(n['@id'] ?? '').startsWith(`${SITE}/contact/#`) || /Page$/.test(n['@type'] ?? ''));
  // on <Head>: webPageType
  const contact = headFor(cfg, { path: '/contact/', title: 'Contact', webPageType: 'ContactPage' });
  assert.deepEqual(nodesOf(contact).map((n) => [n['@type'], n['@id']]), [['ContactPage', `${SITE}/contact/#webpage`]]);
  // the default stays WebPage
  assert.equal(headFor(cfg, { path: '/contact/', title: 'Contact' }).graph['@graph'].find((n) => n['@id'] === `${SITE}/contact/#webpage`)['@type'], 'WebPage');
  // a type that is not a kind of page is refused in words
  assert.throws(() => headFor(cfg, { path: '/contact/', title: 'Contact', webPageType: 'Article' }), /webPageType "Article" is not a kind of page\. Use one of WebPage, AboutPage, CollectionPage, ContactPage, ItemPage, ProfilePage/);
  // a collection's schema with a page type lands on the same node, and <Head>'s own webPageType wins over it
  const pages = normalizeConfig({ siteName: 'Example', siteUrl: SITE, collections: [{ id: 'pages', format: 'json', dir: 'src/content/pages', url: '{uri}', fields: { url: 'uri' }, schema: { type: 'CollectionPage', typeField: 'schemaType', name: 'title' } }], head: { file: 'src/site/head.json' } }, dir);
  const entry = (data) => ({ id: 'contact', data: { uri: '/contact/', title: 'Contact us', ...data } });
  const fromCollection = headFor(pages, { collection: 'pages', entry: entry({}) });
  assert.deepEqual(nodesOf(fromCollection).map((n) => [n['@type'], n['@id'], n.name]), [['CollectionPage', `${SITE}/contact/#webpage`, 'Contact us']]);
  const fromEntry = headFor(pages, { collection: 'pages', entry: entry({ schemaType: 'ContactPage' }) });
  assert.deepEqual(nodesOf(fromEntry).map((n) => n['@type']), ['ContactPage']);
  const fromHead = headFor(pages, { collection: 'pages', entry: entry({ schemaType: 'ContactPage' }), webPageType: 'AboutPage' });
  assert.deepEqual(nodesOf(fromHead).map((n) => n['@type']), ['AboutPage']);
  fs.rmSync(dir, { recursive: true, force: true });
});
