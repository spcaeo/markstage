// The automatic feed's two helpers (src/head/feeds.mjs, docs/HEAD-KIT.md "Feeds"): siteFeeds finds the feeds a site
// builds itself, so the automatic one is left out there; noFeedWarning is the build log's plain words when a site with
// dated collections makes no feed and builds none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { noFeedWarning, siteFeeds } from '../src/head/feeds.mjs';

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-feeds-auto-'));
after(() => fs.rmSync(out, { recursive: true, force: true }));

test('the site’s own feeds: an .xml file at the top that is RSS or Atom; a sitemap is not one', () => {
  assert.deepEqual(siteFeeds(path.join(out, 'none')), [], 'no folder: none');
  fs.writeFileSync(path.join(out, 'sitemap.xml'), '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>');
  assert.deepEqual(siteFeeds(out), []);
  fs.writeFileSync(path.join(out, 'feed.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel></channel></rss>');
  fs.writeFileSync(path.join(out, 'atom.xml'), '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>');
  assert.deepEqual(siteFeeds(out), ['/atom.xml', '/feed.xml']);
});

test('the warning: only for a site with dated collections, no feed and none of its own, naming them', () => {
  const cfg = { collections: [{ id: 'posts', label: 'Blog posts', dated: true }, { id: 'news', label: 'News', dated: true }, { id: 'pages', label: 'Pages', dated: false }] };
  const w = noFeedWarning(cfg, { why: 'feeds is false in src/site/head.json' });
  assert.equal(w, 'Markstage: Blog posts and News have dated pages, but the site makes no RSS feed (feeds is false in src/site/head.json), so people who follow new posts in a feed reader see nothing. Turn the feed on in Site settings → Search & AI.');
  assert.match(noFeedWarning({ collections: [cfg.collections[0]] }, { why: 'head is not in markstage.config' }), /^Markstage: Blog posts has dated pages, .* Add head to markstage\.config and the head kit writes \/rss\.xml/);
  assert.equal(noFeedWarning(cfg, { why: 'x', feeds: [{ path: '/rss.xml' }] }), null, 'it has a feed');
  assert.equal(noFeedWarning(cfg, { why: 'x', own: ['/feed.xml'] }), null, 'it builds its own');
  assert.equal(noFeedWarning({ collections: [cfg.collections[2]] }, { why: 'x' }), null, 'nothing dated');
  assert.equal(noFeedWarning(cfg, {}), null, 'no reason: the site chose its feeds');
});
