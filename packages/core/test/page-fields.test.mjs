// The fields of a JSON entry (site-config.mjs pageFieldOf, docs/CONFIG.md "Fields of a JSON entry"): a JSON collection's `settings`
// names top-level fields of its entries (an author's name, bio and photo; a category page's heading) beside its seo and
// social settings. The editor draws them in the entry's Details panel and takes them from the page (data-ms-field).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientConfig, normalizeConfig } from '@markstage/core/site-config';

const site = (settings, more = {}) => ({
  siteName: 'T',
  collections: [
    { id: 'posts', format: 'md', dir: 'p', settings: [{ type: 'text', key: 'title', label: 'Title' }] },
    { id: 'authors', format: 'json', dir: 'src/content/authors', url: '/author/{id}/', settings, ...more },
  ],
});
const norm = (settings, more) => normalizeConfig(site(settings, more), '/tmp/site');

test('a JSON collection names top-level fields: text, textarea, image, switch and select, beside seo and social', () => {
  const c = norm([
    { type: 'text', key: 'name', label: 'Name', max: 80 },
    { type: 'textarea', key: 'bio' },
    { type: 'image', key: 'photo.src', alt: 'photo.alt' },
    { type: 'switch', key: 'featured', label: 'Featured', default: false },
    { type: 'select', key: 'tone', label: 'Tone', options: [['warm', 'Warm'], ['cool', 'Cool']] },
    { type: 'seo', title: 'seo.title', description: 'seo.description' },
  ]);
  const authors = c.collections[1];
  assert.deepEqual(authors.pageFields, [
    { type: 'text', key: 'name', label: 'Name', max: 80 },
    { type: 'textarea', key: 'bio', label: 'Bio', max: 5000 },
    { type: 'image', key: 'photo.src', alt: 'photo.alt', label: 'Photo' },
    { type: 'switch', key: 'featured', label: 'Featured', default: false },
    { type: 'select', key: 'tone', label: 'Tone', options: [['warm', 'Warm'], ['cool', 'Cool']] },
  ]);
  assert.deepEqual(authors.seo, { title: 'seo.title', description: 'seo.description' });
  assert.deepEqual(authors.settings, [], 'still no Post settings drawer');
  const client = clientConfig(c).collections[1];
  assert.deepEqual(client.pageSettings, { seo: { title: 'seo.title', description: 'seo.description' }, social: null, fields: authors.pageFields });
  assert.deepEqual(c.collections[0].pageFields, [], 'a Markdown collection keeps its fields in its Post settings');
});

test('fields alone give the client its page settings; a collection with none gets none, as before', () => {
  const only = clientConfig(norm([{ type: 'text', key: 'heading' }])).collections[1];
  assert.deepEqual(only.pageSettings, { seo: null, social: null, fields: [{ type: 'text', key: 'heading', label: 'Heading', max: 300 }] });
  assert.equal(clientConfig(norm(undefined)).collections[1].pageSettings, undefined);
  const seoOnly = clientConfig(norm([{ type: 'seo', title: 'seo.title', description: 'seo.description' }])).collections[1];
  assert.deepEqual(seoOnly.pageSettings, { seo: { title: 'seo.title', description: 'seo.description' }, social: null }, 'no fields key without fields');
  assert.equal(norm([{ type: 'text', key: 'hero.heading' }]).collections[1].pageFields[0].label, 'Hero heading', 'a label made from the key');
});

test('the checks name what is wrong, in plain words', () => {
  const bad = (settings, re, more) => assert.throws(() => norm(settings, more), re);
  bad([{ type: 'tags', key: 'x' }], /a JSON collection takes .*text, textarea, image, switch and select/);
  bad([{ type: 'date', key: 'x' }], /a JSON collection takes/);
  bad([{ type: 'author', key: 'x' }], /a JSON collection takes/);
  bad([{ type: 'text' }], /key must be a frontmatter key/);
  bad([{ type: 'text', key: 'a b' }], /key must be a frontmatter key/);
  bad([{ type: 'text', key: 'name' }, { type: 'textarea', key: 'name' }], /"name" is named twice/);
  for (const key of ['seo.title', 'codeInjection.head', 'draft', 'publishAt', 'protected', 'author', '_lock'])
    bad([{ type: 'text', key }], /has its own screen|is never/, undefined);
  // a key JavaScript keeps for itself is simply not allowed (it has no screen of its own)
  for (const key of ['constructor', 'x.__proto__', '__proto__', 'constructor.prototype']) bad([{ type: 'text', key }], new RegExp(`"${key.replace(/\./g, '\\.')}" is not allowed as a key`));
  bad([{ type: 'text', key: 'sections' }], /sections are edited as sections/);
  bad([{ type: 'text', key: 'sections.items' }], /sections are edited as sections/);
  bad([{ type: 'text', key: 'uri' }], /page’s address/, { url: '{uri}' });
  bad([{ type: 'text', key: 'slug' }], /page’s address/, { url: '/author/{slug}/' });
  bad([{ type: 'text', key: 'path' }], /page’s address/, { fields: { url: 'path' } });
  bad([{ type: 'select', key: 'x', from: 'posts' }], /options/);
  bad([{ type: 'select', key: 'x', integration: 'crm' }], /options/);
  bad([{ type: 'select', key: 'x' }], /options/);
  bad([{ type: 'image', key: 'photo', alt: 'a b' }], /alt must be a/);
  bad([{ type: 'switch', key: 'x', default: 'yes' }], /default must be true or false/);
  bad([{ type: 'text', key: 'x', max: -1 }], /max must be/);
});

test('keys that overlap, and an alt or clears key that points at a reserved one, are refused', () => {
  const bad = (settings, re, more) => assert.throws(() => norm(settings, more), re);
  bad([{ type: 'text', key: 'hero' }, { type: 'text', key: 'hero.heading' }], /"hero" and "hero\.heading" overlap/);
  bad([{ type: 'text', key: 'hero.heading' }, { type: 'text', key: 'hero' }], /"hero\.heading" and "hero" overlap/);
  bad([{ type: 'image', key: 'photo' }, { type: 'image', key: 'photo.src' }], /"photo" and "photo\.src" overlap/);
  bad([{ type: 'image', key: 'photo.src', alt: 'photo.alt' }, { type: 'text', key: 'photo.alt' }], /"photo\.alt" is named twice/);
  bad([{ type: 'image', key: 'photo', alt: 'seo.title' }], /"seo\.title" is never a field of the page/);
  bad([{ type: 'image', key: 'photo', clears: ['draft'] }], /"draft" is never a field of the page/);
  bad([{ type: 'image', key: 'photo', alt: 'sections.x' }], /sections are edited as sections/);
  // keys beside each other are fine
  assert.equal(norm([{ type: 'text', key: 'hero.heading' }, { type: 'text', key: 'hero.lead' }, { type: 'text', key: 'heroes' }]).collections[1].pageFields.length, 3);
});

test('a text field has a limit of its own; on the author folder, the Authors screen’s; never the slug', () => {
  const fields = (settings) => norm(settings).collections[1].pageFields;
  assert.deepEqual(fields([{ type: 'text', key: 'heading' }, { type: 'textarea', key: 'blurb' }, { type: 'text', key: 'kicker', max: 40 }]).map((f) => f.max), [300, 5000, 40]);
  const authorsSite = (settings) => normalizeConfig({ ...site(settings), authors: true }, '/tmp/site').collections[1].pageFields;
  // the Authors screen's limits (core authors.mjs): a bio of 20,000 characters, a name of 120; a smaller max is kept
  assert.deepEqual(authorsSite([{ type: 'textarea', key: 'bio' }, { type: 'text', key: 'name' }, { type: 'text', key: 'website', max: 100 }, { type: 'text', key: 'designation', max: 900 }]).map((f) => f.max), [20_000, 120, 100, 200]);
  assert.throws(() => authorsSite([{ type: 'text', key: 'id' }]), /"id" is the author’s slug: it changes only when the author is renamed on the Authors screen/);
  // another folder may have a field called id (the file name is not made from it there)
  assert.equal(fields([{ type: 'text', key: 'id' }])[0].key, 'id');
});
