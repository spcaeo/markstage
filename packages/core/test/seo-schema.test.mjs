// A collection's `schema` mapping (core/src/seo-schema.mjs): checked at config time, and the node it builds from an
// entry's fields, so the headline can never differ from the visible title.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isoDate, resolveSchema, schemaConfigOf, valueAt } from '../src/seo-schema.mjs';

const fail = (m) => {
  throw new Error(m);
};
const cfg = (schema) => schemaConfigOf({ id: 'posts', schema }, fail);

test('a mapping is checked: a type, field keys or fixed values, and nothing reserved', () => {
  assert.equal(cfg(undefined), null);
  assert.deepEqual(cfg({ type: 'BlogPosting', headline: 'title', articleSection: 'categories[0]', inLanguage: { value: 'en-US' } }), {
    type: 'BlogPosting',
    props: { headline: { key: 'title' }, articleSection: { key: 'categories[0]' }, inLanguage: { value: 'en-US' } },
  });
  assert.throws(() => cfg('BlogPosting'), /must be an object/);
  assert.throws(() => cfg({ headline: 'title' }), /type must be a schema\.org type/);
  assert.throws(() => cfg({ type: 'blog' }), /type must be a schema\.org type/);
  assert.throws(() => cfg({ type: 'Article', Headline: 'title' }), /not a schema\.org property name/);
  assert.throws(() => cfg({ type: 'Article', headline: 'the title!' }), /must be a field's key/);
  assert.throws(() => cfg({ type: 'Article', '@id': 'x' }), /set by Markstage/);
});

test('valueAt reads dotted keys and list items', () => {
  const d = { cover: { src: 'a.jpg' }, categories: ['One', 'Two'], seo: { title: 'T' } };
  assert.equal(valueAt(d, 'cover.src'), 'a.jpg');
  assert.equal(valueAt(d, 'categories[1]'), 'Two');
  assert.equal(valueAt(d, 'categories[5]'), undefined);
  assert.equal(valueAt(d, 'seo.missing.deeper'), undefined);
});

test('isoDate takes dates and day strings, and ignores the rest', () => {
  assert.equal(isoDate('2026-11-03'), '2026-11-03T00:00:00.000Z');
  assert.equal(isoDate(new Date('2026-11-03T10:00:00Z')), '2026-11-03T10:00:00.000Z');
  assert.equal(isoDate('soon'), undefined);
  assert.equal(isoDate(''), undefined);
});

const ctx = (over = {}) => ({
  url: 'https://example.com/blog/hello/',
  data: { title: 'Hello', date: '2026-11-03', modified: new Date('2026-11-04T08:00:00Z'), cover: { src: 'uploads/a.jpg' }, tags: ['astro', 'cms'], author: 'sam', categories: ['News'] },
  page: { title: 'The visible headline', description: 'About hello.', image: 'https://example.com/share.png', lang: 'en-US' },
  absolute: (s) => (/^https?:/.test(s) ? s : `https://example.com/${s.replace(/^\//, '')}`),
  orgId: 'https://example.com/#organization',
  ...over,
});

test('an article is built from the fields; its headline is the page’s own unless the mapping names a field', () => {
  const schema = cfg({ type: 'BlogPosting', datePublished: 'date', dateModified: 'modified', image: 'cover.src', author: 'author', articleSection: 'categories[0]', keywords: 'tags' });
  const node = resolveSchema(schema, ctx({ person: (s) => (s === 'sam' ? { '@id': 'https://example.com/author/sam/#person' } : null) }));
  assert.deepEqual(node, {
    '@type': 'BlogPosting',
    '@id': 'https://example.com/blog/hello/#article',
    datePublished: '2026-11-03T00:00:00.000Z',
    dateModified: '2026-11-04T08:00:00.000Z',
    image: { '@type': 'ImageObject', url: 'https://example.com/uploads/a.jpg' },
    author: { '@id': 'https://example.com/author/sam/#person' },
    articleSection: 'News',
    keywords: 'astro, cms',
    headline: 'The visible headline',
    description: 'About hello.',
    inLanguage: 'en-US',
    mainEntityOfPage: { '@id': 'https://example.com/blog/hello/#webpage' },
    publisher: { '@id': 'https://example.com/#organization' },
  });
  const own = resolveSchema(cfg({ type: 'BlogPosting', headline: 'title' }), ctx());
  assert.equal(own.headline, 'Hello', 'a mapped field wins');
});

test('an author with no author file is a plain Person; a missing value leaves the property out; a non-article takes only what is mapped', () => {
  const plain = resolveSchema(cfg({ type: 'Article', author: 'author' }), ctx());
  assert.deepEqual(plain.author, { '@type': 'Person', name: 'sam' });
  const page = resolveSchema(cfg({ type: 'WebPage', name: 'title', datePublished: 'nothing', inLanguage: { value: 'fr-CA' } }), ctx());
  assert.deepEqual(page, { '@type': 'WebPage', '@id': 'https://example.com/blog/hello/#webpage', name: 'Hello', inLanguage: 'fr-CA' });
  assert.equal(resolveSchema(null, ctx()), null);
});

test('typeField: one entry chooses its own type, from the types the mapping knows', () => {
  const schema = cfg({ type: 'WebPage', typeField: 'schemaType', datePublished: 'date', author: 'author' });
  assert.equal(schema.typeField, 'schemaType');
  assert.equal(schema.props.typeField, undefined, 'typeField is not a schema.org property');
  // not set: the collection's own type
  assert.equal(resolveSchema(schema, ctx())['@type'], 'WebPage');
  assert.equal(resolveSchema(schema, ctx({ data: { schemaType: '' } }))['@type'], 'WebPage');
  // set to an article type: the same defaults as a collection-wide Article
  const wide = resolveSchema(cfg({ type: 'BlogPosting', datePublished: 'date', author: 'author' }), ctx());
  const one = resolveSchema(schema, ctx({ data: { ...ctx().data, schemaType: 'BlogPosting' } }));
  assert.deepEqual(one, wide, 'the same node as a collection whose type is BlogPosting');
  assert.equal(one.headline, 'The visible headline');
  assert.deepEqual(one.mainEntityOfPage, { '@id': 'https://example.com/blog/hello/#webpage' });
  assert.deepEqual(one.publisher, { '@id': 'https://example.com/#organization' });
  assert.equal(one['@id'], 'https://example.com/blog/hello/#article');
  // a service type gets the service defaults
  const svc = resolveSchema(schema, ctx({ data: { schemaType: 'Service' } }));
  assert.equal(svc['@type'], 'Service');
  assert.deepEqual(svc.provider, { '@id': 'https://example.com/#organization' });
  // a page type is allowed too
  assert.equal(resolveSchema(schema, ctx({ data: { schemaType: 'AboutPage' } }))['@type'], 'AboutPage');
});

test('typeField: an unknown type stops the build with a plain message; the field key is checked at config time', () => {
  const schema = cfg({ type: 'WebPage', typeField: 'schemaType' });
  assert.throws(() => resolveSchema(schema, ctx({ data: { schemaType: 'Pizza' } })), /blog\/hello\/: the field "schemaType" says "Pizza".*Article.*Service.*WebPage/s);
  assert.throws(() => resolveSchema(schema, ctx({ data: { schemaType: 5 } })), /"5"/);
  assert.throws(() => cfg({ type: 'WebPage', typeField: 'the type!' }), /typeField must be a field's key/);
  assert.throws(() => cfg({ type: 'WebPage', typeField: { value: 'Article' } }), /typeField must be a field's key/);
});
