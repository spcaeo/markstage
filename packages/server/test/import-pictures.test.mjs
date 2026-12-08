// Pictures in the converter (convert/pictures.mjs, @markstage/server/convert, docs/IMPORT.md "Pictures in the
// converter"): brought into the site's media folder through the server's fetch guard, sized from the file or the old
// <img>, kept in the old upload folder with keepPaths, and one file for the same bytes. A local server stands in for
// the old site (made-up example.com names, looked up to 127.0.0.1 by the test's own lookup); nothing live is fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, before, describe, test } from 'node:test';
import { convertHtml, pictureStore } from '../src/convert.mjs';

/** A real PNG of w x h pixels (one colour). */
function png(w, h, shade = 0) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h, shade);
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const FILES = {
  '/wp-content/uploads/2024/05/team-photo.png': png(40, 30),
  '/wp-content/uploads/2023/11/copy-of-team.png': png(40, 30),
  '/images/logo.svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><script>alert(1)</script><rect width="20" height="10"/></svg>'),
  '/files/brief.html': Buffer.from('<!doctype html><html><body>not a picture</body></html>'),
  '/big.png': Buffer.concat([png(10, 10), Buffer.alloc(2048)]),
};

let server;
let port;
const hits = [];
let dir;
const outbound = () => ({ allow: (ip, p) => ip === '127.0.0.1' && p === port, lookup: (_h, _o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]) });
const BASE = () => `http://old.example.com:${port}`;

before(async () => {
  server = http.createServer((req, res) => {
    hits.push(req.url);
    const body = FILES[new URL(req.url, 'http://x').pathname];
    if (!body) return res.writeHead(404).end('no');
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-pictures-'));
});
after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const media = (sub, extra = {}) => pictureStore({ dir: path.join(dir, sub), publicPath: '/media', base: BASE(), outbound: outbound(), now: () => new Date('2026-12-08T10:00:00Z'), ...extra });

describe('pictures in the converter', () => {
  test('off by default: a picture keeps its address, its size comes from the old <img>, nothing is fetched', async () => {
    hits.length = 0;
    const rules = { rules: [{ match: 'ex-card', component: 'Card', props: { image: 'image' } }] };
    const out = await convertHtml(`<div class="ex-card"><img src="/wp-content/uploads/2024/05/team-photo.png" width="400" height="300" alt="Team"></div><p><img src="/a.png" alt="A"></p>`, { base: BASE(), mdx: true, rules });
    assert.deepEqual(hits, []);
    assert.match(out.markdown, /image=\{\{"src":"http:\/\/old\.example\.com:\d+\/wp-content\/uploads\/2024\/05\/team-photo\.png","alt":"Team","width":400,"height":300\}\}/);
    assert.match(out.markdown, /!\[A\]\(http:\/\/old\.example\.com:\d+\/a\.png\)/);
    assert.deepEqual(out.pictures, []);
  });

  test('download: the file in this month’s folder, its size from the file, the text points at it', async () => {
    const store = media('a');
    const rules = { rules: [{ match: 'ex-card', component: 'Card', props: { image: 'image' } }] };
    const out = await convertHtml(`<div class="ex-card"><img src="/wp-content/uploads/2024/05/team-photo.png" width="999" height="999" alt="Team"></div>`, { base: BASE(), mdx: true, rules, media: store });
    assert.match(out.markdown, /image=\{\{"src":"\/media\/2026\/12\/team-photo\.png","alt":"Team","width":40,"height":30\}\}/, 'the file’s own size wins over the attributes');
    assert.deepEqual(fs.readFileSync(path.join(dir, 'a/2026/12/team-photo.png')), FILES['/wp-content/uploads/2024/05/team-photo.png']);
    assert.equal(out.pictures.length, 1);
    assert.equal(out.pictures[0].reused, false);
  });

  test('keepPaths keeps the old upload folder (2024/05), as the server import does', async () => {
    const out = await convertHtml(`<p><img src="/wp-content/uploads/2024/05/team-photo.png" alt="Team"></p>`, { base: BASE(), media: media('b', { keepPaths: true }) });
    assert.match(out.markdown, /!\[Team\]\(\/media\/2024\/05\/team-photo\.png\)/);
    assert.ok(fs.existsSync(path.join(dir, 'b/2024/05/team-photo.png')));
  });

  test('the same bytes are one file: a second address, a second run, a file already in the folder', async () => {
    fs.mkdirSync(path.join(dir, 'c/old'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'c/old/already.png'), FILES['/wp-content/uploads/2023/11/copy-of-team.png']);
    const out = await convertHtml(`<p><img src="/wp-content/uploads/2024/05/team-photo.png" alt="A"> <img src="/wp-content/uploads/2023/11/copy-of-team.png" alt="B"></p>`, { base: BASE(), media: media('c') });
    assert.match(out.markdown, /!\[A\]\(\/media\/old\/already\.png\).*!\[B\]\(\/media\/old\/already\.png\)/s);
    assert.ok(!fs.existsSync(path.join(dir, 'c/2026')), 'nothing new was written');
    assert.ok(out.pictures.every((p) => p.reused));
  });

  test('one store for many texts: a picture is fetched once', async () => {
    hits.length = 0;
    const store = media('d');
    for (const n of [1, 2, 3]) await convertHtml(`<p>Text ${n} <img src="/wp-content/uploads/2024/05/team-photo.png" alt=""></p>`, { base: BASE(), media: store });
    assert.equal(hits.filter((h) => h.includes('team-photo')).length, 1);
  });

  test('an SVG is cleaned as an upload is; a file that is not a picture, a missing one and another site’s keep their address, noted', async () => {
    hits.length = 0;
    const out = await convertHtml(`<p><img src="/images/logo.svg" alt="Logo"><img src="/files/brief.html" alt="x"><img src="/gone.png" alt="y"><img src="https://cdn.example.net/z.png" alt="z"></p>`, { base: BASE(), media: media('e') });
    const saved = fs.readFileSync(path.join(dir, 'e/2026/12/logo.svg'), 'utf8');
    assert.doesNotMatch(saved, /script/);
    assert.match(out.markdown, /!\[Logo\]\(\/media\/2026\/12\/logo\.svg\)/);
    assert.match(out.markdown, /!\[x\]\(http:\/\/old\.example\.com:\d+\/files\/brief\.html\)/);
    const said = out.notes.filter((n) => n.kind === 'image').map((n) => n.text).join('\n');
    assert.match(said, /not a picture/);
    assert.match(said, /answered 404/);
    assert.match(said, /cdn\.example\.net was kept as a link/);
    assert.ok(!hits.some((h) => h.includes('z.png')), 'another site’s picture is not fetched');
  });

  test('the fetch guard is the server’s: a private address is refused, and the size limit holds', async () => {
    const guarded = pictureStore({ dir: path.join(dir, 'f'), base: 'http://127.0.0.1:9', now: () => new Date('2026-12-08T10:00:00Z') });
    const out = await convertHtml(`<p><img src="http://127.0.0.1:9/a.png" alt="a"></p>`, { base: 'http://127.0.0.1:9', media: guarded });
    assert.match(out.notes.map((n) => n.text).join('\n'), /not on the public internet/);
    const small = await convertHtml(`<p><img src="/big.png" alt="b"></p>`, { base: BASE(), media: media('g', { maxBytes: 1000 }) });
    assert.match(small.markdown, /!\[b\]\(http:/);
    assert.equal(small.pictures[0].problem !== undefined, true);
  });

  test('an HTML section gets width and height on its pictures', async () => {
    const rules = { rules: [{ match: 'ex-txt', section: 'text', props: { html: 'html' } }] };
    const out = await convertHtml(`<div class="ex-txt"><p><img src="/wp-content/uploads/2024/05/team-photo.png" alt="T"></p></div>`, { base: BASE(), rules, sections: true, media: media('h') });
    assert.equal(out.sections[0].value.html, '<p><img src="/media/2026/12/team-photo.png" alt="T" width="40" height="30"></p>');
  });

  test('the store is checked: a folder is needed', () => {
    assert.throws(() => pictureStore({}), /media\.dir/);
  });
});
