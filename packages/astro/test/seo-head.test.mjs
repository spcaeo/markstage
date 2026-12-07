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

test('a broken settings file stops the build in plain words', () => {
  fs.writeFileSync(path.join(root, 'src/site/head.json'), JSON.stringify({ social: { twitterCard: 'huge' } }));
  assert.throws(() => headFor(cfg, { path: '/', title: 'x' }), /social\.twitterCard/);
  fs.writeFileSync(path.join(root, 'src/site/head.json'), '{ nope');
  assert.throws(() => headFor(cfg, { path: '/', title: 'x' }), /not valid JSON/);
});
