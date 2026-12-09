// The feeds a site gets (src/head-feeds.mjs, docs/HEAD-KIT.md "Feeds"): automatic when `feeds` is missing or [],
// none when it is false, exactly the listed ones otherwise; a collection is dated by its config, not by guessing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoFeeds, feedModeOf, feedsOf, isDated, readHead } from '../src/head.mjs';

const posts = { id: 'posts', dated: true };
const news = { id: 'news', dated: true };
const pages = { id: 'pages', dated: false };

test('feeds missing or [] is automatic, false is off, a list is the site’s own', () => {
  assert.equal(feedModeOf(undefined), 'auto');
  assert.equal(feedModeOf([]), 'auto');
  assert.equal(feedModeOf(false), 'off');
  assert.equal(feedModeOf([{ id: 'blog' }]), 'own');
  assert.equal(readHead(null).head.feedMode, 'auto');
  assert.equal(readHead({ feeds: [] }).head.feedMode, 'auto');
  const off = readHead({ feeds: false });
  assert.deepEqual(off.issues, []);
  assert.equal(off.head.feedMode, 'off');
  assert.deepEqual(off.head.feeds, []);
  const own = readHead({ feeds: [{ id: 'blog', title: 'Blog', path: '/blog/rss.xml', collections: ['posts'] }] }, { collections: ['posts'] });
  assert.equal(own.head.feedMode, 'own');
  assert.equal(readHead({ feeds: true }).issues[0].message, 'feeds must be a list of feeds, or false for no feeds.');
});

test('the automatic feed: /rss.xml of every dated collection, the site name as title, at most 50', () => {
  assert.deepEqual(autoFeeds([posts, pages, news], { siteName: ' Example Co ' }), [{ id: 'rss', title: 'Example Co', description: '', path: '/rss.xml', collections: ['posts', 'news'], limit: 50 }]);
  assert.deepEqual(autoFeeds([pages], { siteName: 'Example Co' }), [], 'no dated collection: no feed');
  assert.equal(autoFeeds([posts]).at(0).title, 'Feed', 'a site with no name still has a title');
  const ctx = { collections: [posts, pages], siteName: 'Example Co' };
  assert.deepEqual(feedsOf(readHead(null).head, ctx).map((f) => f.path), ['/rss.xml']);
  assert.deepEqual(feedsOf(readHead({ feeds: false }).head, ctx), []);
  const own = readHead({ feeds: [{ id: 'blog', title: 'Blog', path: '/blog/rss.xml', collections: ['posts'], limit: 10 }] }, { collections: ['posts', 'pages'] }).head;
  assert.deepEqual(feedsOf(own, ctx), [{ id: 'blog', title: 'Blog', description: '', path: '/blog/rss.xml', collections: ['posts'], limit: 10 }]);
});

test('a collection is dated when its config names its date field or has a date setting, and it has pages', () => {
  assert.equal(isDated({ id: 'posts', url: '/blog/{id}/', fields: { date: 'publishedAt' } }), true);
  assert.equal(isDated({ id: 'posts', url: (e) => `/blog/${e.id}/`, fields: { date: 'date' } }), true);
  assert.equal(isDated({ id: 'posts', url: '/blog/{id}/', settings: [{ type: 'date', key: 'date', label: 'Publish date' }] }), true);
  assert.equal(isDated({ id: 'posts', url: '/blog/{id}/', fields: { date: 'when' }, settings: [] }), true);
  assert.equal(isDated({ id: 'pages', url: '/{id}/' }), false, 'the default date key alone says nothing');
  assert.equal(isDated({ id: 'pages', url: '/{id}/', settings: [{ type: 'date', key: 'reviewed' }] }), false, 'a date setting of another key');
  assert.equal(isDated({ id: 'posts', fields: { date: 'date' } }), false, 'no page address: nothing to link to');
  assert.equal(isDated({ id: 'posts', url: '/blog/{id}/', fields: { date: null }, settings: [{ type: 'date', key: 'date' }] }), false, 'fields.date: null says it has none');
});

test('the site config marks each collection dated or not, for the build and the server', async () => {
  const { normalizeConfig } = await import('../src/site-config.mjs');
  const cfg = normalizeConfig(
    {
      siteName: 'Example Co',
      collections: [
        { id: 'posts', format: 'md', dir: 'src/content/posts', url: '/blog/{id}/', fields: { date: 'publishedAt' } },
        { id: 'news', format: 'md', dir: 'src/content/news', url: '/news/{id}/', settings: [{ type: 'date', key: 'date', label: 'Publish date' }] },
        { id: 'pages', format: 'json', dir: 'src/content/pages', url: '/{id}/' },
      ],
    },
    '/tmp/ms-site',
  );
  assert.deepEqual(cfg.collections.map((c) => [c.id, c.dated]), [['posts', true], ['news', true], ['pages', false]]);
  assert.deepEqual(autoFeeds(cfg.collections, { siteName: cfg.siteName })[0].collections, ['posts', 'news']);
});
