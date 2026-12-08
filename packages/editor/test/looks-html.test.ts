// Telling a rich value from a plain one (src/looks-html.ts): the same answers as the pattern it replaced, in time that
// grows in step with the text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeHtml } from '../src/looks-html.ts';
import { hasHtml } from '../src/pages/schema.ts';

const OLD = /<\/?[a-z][^>]*>|&[a-z#0-9]+;/i;

test('the same answers as the old pattern', () => {
  for (const s of ['plain words', '<p>Hi</p>', '</b>', 'a < b and c > d', 'a <b', 'x<1>', 'Tom &amp; Jerry', 'R&D', '&#8217;', '&;', '<', '>', '<a<a<a', '<a<a<a>', 'if a<b then', '1 <2> 3', '<!-- c -->', '<3', '']) {
    assert.equal(looksLikeHtml(s), OLD.test(s), JSON.stringify(s));
    assert.equal(hasHtml(s), OLD.test(s), `schema: ${JSON.stringify(s)}`);
  }
});

test('"<a" repeated, with no ">": linear', () => {
  const s = '<a'.repeat(200_000);
  const t = performance.now();
  assert.equal(looksLikeHtml(s), false);
  assert.equal(hasHtml(s), false);
  assert.ok(performance.now() - t < 400, `${(performance.now() - t).toFixed(0)} ms`);
  assert.equal(looksLikeHtml(`${s}>`), true);
});
