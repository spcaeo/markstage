// The demo's video block has a placeholder address (letters x only) that plays an error. It must say so plainly, on its
// poster and in the article text, and a placeholder must not be described to search engines as a real video
// (VideoObject data). With a real-looking address the data is there, with its length, date, poster and chapters.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { build, builtPages, root } from './pages-helpers.mjs';
import { buildCopy, editFile } from './throwaway.mjs';

const POST = 'src/content/posts/watch-a-pilot-week.md';
const PAGE = 'guides/watch-a-pilot-week/index.html';
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'");
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
  const d = JSON.parse(m[1]);
  return Array.isArray(d['@graph']) ? d['@graph'] : [d];
});
const videoObjects = (html) => jsonLd(html).filter((d) => d['@type'] === 'VideoObject');

let html;
before(() => {
  build();
  html = builtPages().find((p) => p.file === PAGE)?.html ?? '';
  assert.ok(html, 'the video post is built');
});

test('a video with the placeholder address says so on its poster and in the article text', () => {
  const poster = html.match(/<div class="video__frame">\s*<span class="video__note" data-video-placeholder>([^<]*)<\/span>/);
  assert.ok(poster, 'a note on the poster, before the play button');
  assert.match(decode(poster[1]), /Placeholder video/);
  const source = fs.readFileSync(path.join(root, POST), 'utf8');
  assert.match(source, /This demo video is a placeholder/, 'the article says it too');
  assert.match(decode(html.replace(/<[^>]+>/g, ' ')), /This demo video is a placeholder/, 'and the built page shows it');
  // the style guide's own video block carries the note as well
  const guide = builtPages().find((p) => p.file === 'guides/article-style-guide/index.html').html;
  assert.match(guide, /class="video__note" data-video-placeholder/);
});

test('the note is on the placeholder only: a block with a real-looking address has none, and the player still waits for a click', () => {
  const copy = buildCopy((dir) => editFile(dir, POST, (text) => text.replaceAll('xxxxxxxxxxx', 'abcdEFGhij1')));
  try {
    const page = copy.read(PAGE);
    assert.doesNotMatch(page, /video__note/, 'no note');
    assert.ok(!/<iframe/i.test(page), 'no player before a click');
    // and its data is there: a VideoObject with its length, its date, a full poster address and its chapters as clips
    const [v] = videoObjects(page);
    assert.ok(v, 'VideoObject data');
    assert.equal(v.duration, 'PT4M12S');
    assert.equal(v.uploadDate, '2026-12-02');
    assert.ok(v.thumbnailUrl[0].startsWith('https://'), 'a full poster address');
    assert.ok(v.hasPart.length >= 4 && v.hasPart[0].startOffset === 0, 'chapters as clips');
    assert.ok(v.embedUrl.endsWith('/abcdEFGhij1'));
  } finally {
    copy.cleanup();
  }
});

// A VideoObject for a placeholder tells search engines about a video that does not exist. PostLayout.astro builds it
test('a video with the placeholder address has no VideoObject data', () => {
  assert.deepEqual(videoObjects(html), []);
});
