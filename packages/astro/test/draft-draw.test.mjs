// drawPage (src/draft-draw.mjs): a page asked of the dev server in memory, with its limits. The dev server here is a
// function; the real one is test/draft-dev.test.mjs.
import assert from 'node:assert/strict';
import { Socket } from 'node:net';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { drawHandler, drawPage, DRAW_PATH, KEY_HEADER } from '../src/draft-draw.mjs';
import { currentDraft } from '../src/draft-store.mjs';

const draw = (handle, more = {}) => drawPage({ handle, socket: new Socket(), host: '127.0.0.1:4321', path: '/a/', collection: 'pages', id: 'a', data: { title: 'T' }, ...more });

test('the page is asked for as a plain visit, with the draft there for that request alone', async () => {
  let seen;
  const r = await draw(async (req, res) => {
    await new Promise((f) => setTimeout(f, 5));
    const d = currentDraft();
    d.used = true;
    seen = { method: req.method, url: req.url, headers: req.headers, data: d.data };
    res.writeHead(200, { 'content-type': 'text/html' });
    res.write('<p>');
    res.end(Buffer.from('é</p>'));
  });
  assert.deepEqual(r, { status: 200, html: '<p>é</p>', used: true, problem: null });
  assert.deepEqual(seen, { method: 'GET', url: '/a/', headers: { host: '127.0.0.1:4321', accept: 'text/html' }, data: { title: 'T' } });
  assert.equal(currentDraft(), null);
});

test('a page that never answers is given up on, and its draft is gone for whatever of it still runs', async () => {
  let draft;
  const r = await draw(() => void (draft = currentDraft()), { timeoutMs: 30 });
  assert.equal(r.status, 504);
  assert.match(r.problem, /too long/);
  assert.equal(draft.data, undefined);
});

test('a page that is too large, throws, or is not there: a problem in words, never an exception', async () => {
  const big = await draw((req, res) => {
    for (let i = 0; i < 20; i++) res.write(Buffer.alloc(1024 * 1024));
    res.end();
  });
  assert.equal(big.status, 413);
  assert.equal(big.html, '');
  assert.match((await draw(() => { throw new Error('boom'); })).problem, /boom/);
  assert.equal((await draw((req, res, next) => next())).status, 404);
  assert.equal((await draw((req, res, next) => next(new Error('bad')))).status, 500);
});

test('`ended` is said once, when the page is no longer being drawn, not when it is given up on', async () => {
  let ends = 0;
  const ended = () => void ends++;
  let res;
  const late = await draw((_, r) => void (res = r), { timeoutMs: 20, ended });
  assert.equal(late.status, 504);
  assert.equal(ends, 0, 'it still runs');
  res.end('late');
  assert.equal(ends, 1);
  await draw((_, r) => r.end('ok'), { ended });
  await draw((_, r, next) => next(), { ended });
  await draw(() => { throw new Error('boom'); }, { ended });
  assert.equal(ends, 4);
  // one that never ends is let go of in the end
  await draw(() => {}, { timeoutMs: 10, heldMs: 30, ended });
  assert.equal(ends, 4);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(ends, 5);
});

test('the server’s address: a few pages drawn at once, also counting those nobody waits for any more', async () => {
  const running = [];
  const server = { middlewares: (req, res) => void running.push(res), config: { root: '/' } };
  const handler = drawHandler(server, 'key');
  const ask = () => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ path: '/a/', collection: 'pages', id: 'a', data: {} }))]), { url: DRAW_PATH, method: 'POST', headers: { [KEY_HEADER]: 'key' }, socket: Object.defineProperty(new Socket(), 'remoteAddress', { value: '127.0.0.1' }) });
    return new Promise((done) => {
      const res = { setHeader() {}, end: (text) => done({ status: res.statusCode, body: JSON.parse(text) }) };
      void handler(req, res, () => {});
    });
  };
  const waiting = Array.from({ length: 20 }, ask);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(running.length, 4);
  const refused = await Promise.all(waiting.slice(4));
  assert.ok(refused.every((r) => r.status === 429 && r.body.error === 'busy'));
  for (const r of running.splice(0)) r.end('done');
  assert.ok((await Promise.all(waiting.slice(0, 4))).every((r) => r.status === 200 && r.body.html === 'done'));
  const again = ask();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(running.length, 1, 'their places are free again');
  running[0].end('done');
  assert.equal((await again).status, 200);
});
