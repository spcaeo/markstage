// The article block pack (markstage/blocks/markdown.mjs): every demo post reads into its boxes and writes back byte for
// byte, so opening and saving a post in Markstage changes nothing, and each box the style guide holds is recognised.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createConverter } from '@markstage/core';
import pack from '../markstage/blocks/markdown.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'src/content/posts');
const md = createConverter({ packs: [pack] });

function typesOf(doc) {
  const seen = {};
  const walk = (n) => {
    seen[n.type] = (seen[n.type] ?? 0) + 1;
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return seen;
}

test('every demo post round-trips byte for byte', () => {
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const { doc } = md.mdToDoc(text);
    assert.equal(md.docToMd(doc, text), text, f);
  }
});

test('the style guide holds one of each box and keeps none of them as raw HTML', () => {
  const text = fs.readFileSync(path.join(dir, 'article-style-guide.md'), 'utf8');
  const types = typesOf(md.mdToDoc(text).doc);
  for (const box of ['takeaways', 'callout', 'steps', 'stats', 'sources', 'tableStack', 'video', 'faq']) assert.ok(types[box] >= 1, `${box} is read as a box`);
  assert.equal(types.rawHtml ?? 0, 0, 'nothing stays raw HTML');
});

test('a box edited in the document prints the HTML the build reads', () => {
  const text = fs.readFileSync(path.join(dir, 'article-style-guide.md'), 'utf8');
  const { doc } = md.mdToDoc(text);
  const callout = doc.content.find((n) => n.type === 'callout');
  callout.attrs.button = 'Talk to us';
  const out = md.docToMd(doc, text);
  assert.ok(out.includes('<a class="button" href="/contact/" data-cta>Talk to us</a>'), 'the button keeps data-cta');
  const stats = doc.content.find((n) => n.type === 'stats');
  stats.attrs.stats.push({ num: '2.5', label: 'a decimal' });
  assert.ok(md.docToMd(doc, text).includes('data-count="2.5" data-decimals="1">2.5</span>'), 'a decimal figure writes its decimals');
});

test('a video keeps its settings in the opening tag', () => {
  const text = fs.readFileSync(path.join(dir, 'watch-a-pilot-week.md'), 'utf8');
  const { doc } = md.mdToDoc(text);
  const video = doc.content.find((n) => n.type === 'video');
  assert.deepEqual({ ...video.attrs }, { id: 'xxxxxxxxxxx', title: 'A pilot week, day by day', length: '4:12', date: '2026-12-02', poster: 'posts/video-poster-pilot-week.svg' });
  video.attrs.title = 'A "quoted" title';
  assert.ok(md.docToMd(doc, text).includes('data-title="A &quot;quoted&quot; title"'), 'quotes are escaped');
});
