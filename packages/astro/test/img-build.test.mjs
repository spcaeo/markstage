// The Img component (src/Img.astro) in a real Astro build of test/fixtures/img-site, whose config says images.eager 2:
// the first two pictures of a page are eager and the first of them also has fetchpriority="high"; every other picture
// is lazy. `priority` on one picture loads it first whatever its place; `priority={false}` keeps it lazy and out of the
// count. A second page counts again from its own first picture (docs/CONFIG.md "Pictures that load first").
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSite } from './build-site.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/img-site');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-img-'));
const saved = { preview: process.env.MARKSTAGE_PREVIEW };

before(async () => {
  delete process.env.MARKSTAGE_PREVIEW;
  await buildSite({ root, outDir: path.join(tmp, 'dist'), logLevel: 'error', cacheDir: path.join(tmp, 'cache') });
}, { timeout: 240_000 });
after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  if (saved.preview === undefined) delete process.env.MARKSTAGE_PREVIEW;
  else process.env.MARKSTAGE_PREVIEW = saved.preview;
});

/** each picture of a built page: its alt, loading and fetchpriority, in page order */
const pictures = (file) =>
  [...fs.readFileSync(path.join(tmp, 'dist', file), 'utf8').matchAll(/<img\b[^>]*>/g)].map((m) => {
    const attr = (name) => new RegExp(`\\s${name}="([^"]*)"`).exec(m[0])?.[1] ?? null;
    return { alt: attr('alt'), loading: attr('loading'), fetchpriority: attr('fetchpriority'), decoding: attr('decoding'), width: attr('width'), class: attr('class') };
  });

test('images.eager 2: the first two pictures are eager, the first also loads first, the rest are lazy', () => {
  const p = pictures('index.html');
  assert.deepEqual(p.map((x) => [x.alt, x.loading, x.fetchpriority]), [
    ['Picture 1', 'eager', 'high'],
    ['Picture 2', 'eager', null],
    ['Picture 3', 'lazy', null],
    ['Picture 4', 'lazy', null],
  ]);
  assert.equal(p[0].width, '800', 'the other attributes pass through');
  assert.equal(p[0].class, 'pic');
  assert.equal(p[2].decoding, 'async');
});

test('priority takes a place and loads first; priority={false} is lazy and not counted', () => {
  const p = pictures('priority/index.html');
  assert.deepEqual(p.map((x) => [x.alt, x.loading, x.fetchpriority]), [
    ['A', 'lazy', null],
    ['B', 'eager', 'high'],
    ['C', 'eager', 'high'],
    ['D', 'lazy', null],
    ['E', 'eager', 'high'],
  ]);
});
