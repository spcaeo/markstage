// The picture reader (src/seo/image-info.mjs) and what <Head> does with it: og:image:width / height / type / secure_url and
// the alt of the default share picture. The files are built byte by byte here, so no image tool is needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { normalizeConfig } from '../src/config.mjs';
import { imageFileOf, imageInfoFor, imageInfoOfBytes } from '../src/seo/image-info.mjs';
import { headFor } from '../src/seo/index.mjs';

const be32 = (n) => Buffer.from([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const le16 = (n) => Buffer.from([n & 255, (n >>> 8) & 255]);
const le24 = (n) => Buffer.from([n & 255, (n >>> 8) & 255, (n >>> 16) & 255]);

const png = (w, h) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), be32(13), Buffer.from('IHDR'), be32(w), be32(h), Buffer.from([8, 6, 0, 0, 0])]);
const gif = (w, h) => Buffer.concat([Buffer.from('GIF89a'), le16(w), le16(h), Buffer.from([0, 0, 0])]);
// a JPEG with an app segment (EXIF-like) before the frame header, as a camera's file has
const jpeg = (w, h) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x0a]), Buffer.alloc(8, 1), Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])]);
const riff = (kind, body) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.from(kind), Buffer.alloc(4), body]);
const webpX = (w, h) => riff('VP8X', Buffer.concat([Buffer.alloc(4), le24(w - 1), le24(h - 1)]));
const webpL = (w, h) => {
  const bits = ((h - 1) << 14) | (w - 1);
  const b = Buffer.alloc(5);
  b[0] = 0x2f;
  b.writeUInt32LE(bits >>> 0, 1);
  return riff('VP8L', b);
};
const webpLossy = (w, h) => riff('VP8 ', Buffer.concat([Buffer.from([0, 0, 0, 0x9d, 0x01, 0x2a]), le16(w), le16(h)]));
const avif = (w, h) => Buffer.concat([be32(24), Buffer.from('ftypavif'), Buffer.alloc(12), be32(20), Buffer.from('ispe'), Buffer.alloc(4), be32(w), be32(h)]);
const svg = (attrs) => Buffer.from(`<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><rect/></svg>`);

test('the reader gives width, height and type for each kind of picture', () => {
  assert.deepEqual(imageInfoOfBytes(png(1200, 630)), { width: 1200, height: 630, type: 'image/png' });
  assert.deepEqual(imageInfoOfBytes(gif(320, 200)), { width: 320, height: 200, type: 'image/gif' });
  assert.deepEqual(imageInfoOfBytes(jpeg(1600, 900)), { width: 1600, height: 900, type: 'image/jpeg' });
  assert.deepEqual(imageInfoOfBytes(webpX(1200, 630)), { width: 1200, height: 630, type: 'image/webp' });
  assert.deepEqual(imageInfoOfBytes(webpL(800, 600)), { width: 800, height: 600, type: 'image/webp' });
  assert.deepEqual(imageInfoOfBytes(webpLossy(640, 480)), { width: 640, height: 480, type: 'image/webp' });
  assert.deepEqual(imageInfoOfBytes(avif(1024, 512)), { width: 1024, height: 512, type: 'image/avif' });
  assert.deepEqual(imageInfoOfBytes(svg('width="120px" height="60"')), { width: 120, height: 60, type: 'image/svg+xml' });
  assert.deepEqual(imageInfoOfBytes(svg('viewBox="0 0 24 12"')), { width: 24, height: 12, type: 'image/svg+xml' });
  assert.deepEqual(imageInfoOfBytes(svg('width="100%"')), { type: 'image/svg+xml' }, 'no size, but the type');
});

test('what is not a picture, or is cut short, gives nothing', () => {
  assert.equal(imageInfoOfBytes(Buffer.from('just some text, not a picture at all')), null);
  assert.equal(imageInfoOfBytes(Buffer.alloc(4)), null);
  assert.equal(imageInfoOfBytes(null), null);
  assert.deepEqual(imageInfoOfBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0, 0, 0, 0])), { type: 'image/jpeg' });
});

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'markstage-seo-img-')));
const SITE = 'https://www.example.com';
let cfg;
const write = (rel, data) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), data);
};
const settings = (social) => write('src/site/head.json', JSON.stringify({ social }));
const tag = (m, name, by = 'property') => m.tags.find((t) => t.attrs[by] === name)?.attrs.content;

before(() => {
  write('public/share.png', png(1200, 630));
  write('public/uploads/2026/cover.jpg', jpeg(1600, 900));
  write('public/odd name.webp', webpX(800, 400));
  write('src/assets/uploads/inside.png', png(10, 10));
  write('notes.txt', 'a secret outside public');
  settings({ siteName: 'Example Co', image: '/share.png', imageAlt: 'The Example Co logo on lime' });
  cfg = normalizeConfig(
    {
      siteName: 'Example',
      siteUrl: SITE,
      head: { file: 'src/site/head.json' },
      media: { dir: 'public/uploads' },
      collections: [{ id: 'posts', format: 'md', dir: 'src/content/posts', url: '/blog/{id}/', settings: [{ type: 'image', key: 'cover.src', alt: 'cover.alt', label: 'Cover' }], schema: { type: 'BlogPosting' } }],
    },
    root,
  );
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('where a picture address is on disk: under public/ or in the media folder, never outside, never another site', () => {
  assert.equal(imageFileOf(cfg, '/share.png'), path.join(root, 'public/share.png'));
  assert.equal(imageFileOf(cfg, `${SITE}/share.png?v=2`), path.join(root, 'public/share.png'), 'a full address on the site itself');
  assert.equal(imageFileOf(cfg, '/odd%20name.webp'), path.join(root, 'public/odd name.webp'));
  assert.equal(imageFileOf(cfg, '2026/cover.jpg'), path.join(root, 'public/uploads/2026/cover.jpg'), 'a media path');
  assert.equal(imageFileOf(cfg, 'https://cdn.other.com/a.png'), null);
  assert.equal(imageFileOf(cfg, '/../notes.txt'), null);
  assert.equal(imageFileOf(cfg, '../../notes.txt'), null);
  assert.equal(imageFileOf(cfg, '/%2e%2e/notes.txt'), null);
  assert.equal(imageInfoFor(cfg, '/missing.png'), null);
});

test('the default share picture: its size and type are in the head, and its own alt text is kept', () => {
  const m = headFor(cfg, { path: '/', title: 'Welcome' });
  assert.equal(tag(m, 'og:image'), `${SITE}/share.png`);
  assert.equal(tag(m, 'og:image:width'), '1200');
  assert.equal(tag(m, 'og:image:height'), '630');
  assert.equal(tag(m, 'og:image:type'), 'image/png');
  assert.equal(tag(m, 'og:image:secure_url'), `${SITE}/share.png`);
  assert.equal(tag(m, 'og:image:alt'), 'The Example Co logo on lime');
  assert.equal(tag(m, 'twitter:image:alt', 'name'), 'The Example Co logo on lime');
  const page = m.graph['@graph'].find((n) => n['@type'] === 'WebPage');
  assert.deepEqual(page.primaryImageOfPage, { '@type': 'ImageObject', url: `${SITE}/share.png`, width: 1200, height: 630 });
});

test('a page’s own picture is read from the media folder, with the page’s alt', () => {
  const entry = { id: 'a', data: { title: 'A post', cover: { src: '2026/cover.jpg', alt: 'A desk with a lamp' } } };
  const m = headFor(cfg, { collection: 'posts', entry });
  assert.equal(tag(m, 'og:image'), `${SITE}/uploads/2026/cover.jpg`);
  assert.equal(tag(m, 'og:image:width'), '1600');
  assert.equal(tag(m, 'og:image:height'), '900');
  assert.equal(tag(m, 'og:image:type'), 'image/jpeg');
  assert.equal(tag(m, 'og:image:alt'), 'A desk with a lamp', 'the page’s alt, not the default picture’s');
});

test('a page with no picture of its own and no alt uses the default picture’s alt; without imageAlt the title', () => {
  const entry = { id: 'b', data: { title: 'Plain post' } };
  assert.equal(tag(headFor(cfg, { collection: 'posts', entry }), 'og:image:alt'), 'The Example Co logo on lime');
  settings({ siteName: 'Example Co', image: '/share.png' });
  assert.equal(tag(headFor(cfg, { collection: 'posts', entry }), 'og:image:alt'), 'Plain post', 'the page’s title when the site gives no alt');
});

test('a picture the build cannot read gives no size; a remote one is not fetched', () => {
  settings({ siteName: 'Example Co', image: 'https://cdn.other.com/share.png' });
  const m = headFor(cfg, { path: '/', title: 'Welcome' });
  assert.equal(tag(m, 'og:image'), 'https://cdn.other.com/share.png');
  for (const k of ['og:image:width', 'og:image:height', 'og:image:type', 'og:image:secure_url']) assert.equal(tag(m, k), undefined, k);
  settings({ siteName: 'Example Co', image: '/missing.png' });
  assert.equal(tag(headFor(cfg, { path: '/', title: 'Welcome' }), 'og:image:width'), undefined);
});

test('a changed picture file is read again', () => {
  settings({ siteName: 'Example Co', image: '/share.png' });
  assert.equal(tag(headFor(cfg, { path: '/', title: 'W' }), 'og:image:width'), '1200');
  write('public/share.png', png(1500, 700));
  assert.equal(tag(headFor(cfg, { path: '/', title: 'W' }), 'og:image:width'), '1500');
});
