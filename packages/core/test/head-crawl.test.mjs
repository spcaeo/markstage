// The head kit's `sitemap` and `robots` settings and robots.txt itself (core/src/head-crawl.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readHead } from '../src/head.mjs';
import { AI_CRAWLERS, robotsText } from '../src/head-crawl.mjs';

test('both are off, with their defaults, until the file says so', () => {
  const { head, issues } = readHead(null);
  assert.deepEqual(issues, []);
  assert.deepEqual(head.sitemap, { enabled: false, images: false });
  assert.deepEqual(head.robots, { enabled: false, blockAi: [], disallow: [] });
});

test('good settings are kept; a repeated crawler or path counts once', () => {
  const { head, issues } = readHead({ sitemap: { enabled: true, images: true }, robots: { enabled: true, blockAi: ['gptbot', 'ccbot', 'gptbot'], disallow: ['/private/', '/search', '/search'] } });
  assert.deepEqual(issues, []);
  assert.deepEqual(head.sitemap, { enabled: true, images: true });
  assert.deepEqual(head.robots, { enabled: true, blockAi: ['gptbot', 'ccbot'], disallow: ['/private/', '/search'] });
});

test('each wrong value is named in plain words', () => {
  const { issues } = readHead({ sitemap: { enabled: 'yes', extra: 1 }, robots: { blockAi: ['skynet'], disallow: ['private', '/a?b=1'], enabled: 1, more: 1 } });
  assert.deepEqual(issues.map((i) => i.path).sort(), ['robots.blockAi.0', 'robots.disallow.0', 'robots.disallow.1', 'robots.enabled', 'robots.more', 'sitemap.enabled', 'sitemap.extra']);
  assert.match(issues.find((i) => i.path === 'robots.blockAi.0').message, /gptbot/);
  assert.equal(readHead({ sitemap: [] }).issues[0].path, 'sitemap');
  assert.equal(readHead({ robots: 'x' }).issues[0].path, 'robots');
});

test('robots.txt: everything allowed, each blocked AI crawler by its own name, the sitemap last', () => {
  assert.equal(robotsText({ blockAi: [], disallow: [] }, { sitemapUrl: 'https://www.example.com/sitemap.xml' }), 'User-agent: *\nAllow: /\n\nSitemap: https://www.example.com/sitemap.xml\n');
  const text = robotsText({ blockAi: ['gptbot', 'claudebot'], disallow: ['/private/', '/search'] }, { sitemapUrl: null });
  assert.equal(text, 'User-agent: *\nDisallow: /private/\nDisallow: /search\n\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /\n');
});

test('every AI crawler has an id, the name it sends, who runs it and what it is for', () => {
  assert.ok(AI_CRAWLERS.length >= 10);
  assert.equal(new Set(AI_CRAWLERS.map((c) => c.id)).size, AI_CRAWLERS.length);
  for (const c of AI_CRAWLERS) assert.ok(c.id && c.agent && c.by && c.what.length > 10, c.id);
});
