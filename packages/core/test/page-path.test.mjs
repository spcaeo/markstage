// Which addresses a page may be drawn at with unsaved changes (src/page-path.mjs): a page of the site, never one of
// the dev server's own addresses, however it is written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPagePath } from '../src/page-path.mjs';

test('a page of the site', () => {
  for (const p of ['/', '/about/', '/fr-ca/a_b/c-d.html', '/caf%C3%A9/', '/café/', '/100%25/', '/a%20b/', '/_x/', '/@'.replace('@', 'at@x')]) assert.equal(isPagePath(p), true, p);
});

test('anything else: the dev server’s tools and files, a query, another host, a way out, however spelled', () => {
  const no = [
    '', 'about/', null, 7, '//example.com/', 'https://example.com/', '/\\example.com', '/a//b/',
    '/__open-in-editor', '/__inspect/', '/__markstage/draw', '/docs/__open-in-editor', '/%5f%5fopen', '/%5F_open', '/%255f%255fopen', '/%25255f%25255fopen',
    '/@fs/etc/x', '/@id/x', '/%40fs/x', '/docs/@fs/x', '/%2f@fs/', '/%2F%2Fexample.com/', '/a%2f%2fb',
    '/?x=1', '/a/?file=x', '/a/#b', '/a%3Fb', '/a%23b', '/a%253fb',
    '/../x', '/a/../__x', '/a/%2e%2e/b', '/a/./b', '/.env', '/.git/config', '/%2eenv',
    '/a\\b', '/a%5cb', '/a\0b', '/a%00b', '/a\nb', '/a%0d%0ab', '/%', '/%zz/', `/${'a'.repeat(3000)}/`,
  ];
  for (const p of no) assert.equal(isPagePath(p), false, JSON.stringify(p)?.slice(0, 60));
});
