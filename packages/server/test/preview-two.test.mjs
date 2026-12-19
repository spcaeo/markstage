// Two people with a preview open at once (src/preview/hmr.mjs). The preview has one copy of the site, which shows one
// person's unsaved state at a time, and its dev server tells every open page about every change in it: so one person's
// page load made the other's page load, and that one the first's, without end. Here a stand-in dev server that says
// "reload" when a file changes, as `astro dev` does, and browsers that do as they are told; a real one is
// e2e/two-previews.e2e.mjs. Also what else comes over that socket: a stylesheet of a new commit, the error of a page that
// failed (its own person's alone), and who may keep one open.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { messageFilter, textFrame } from '../src/preview/hmr.mjs';
import { as, freePort, makeFixture, startServer } from './helpers.mjs';

const FAKE_DEV = `import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
const DIR = 'src/content/blog/';
const sockets = new Set();
const frame = (o) => { const b = Buffer.from(JSON.stringify(o)); return Buffer.concat([b.length < 126 ? Buffer.from([0x81, b.length]) : Buffer.from([0x81, 126, b.length >> 8, b.length & 255]), b]); };
const tell = (o) => { for (const s of sockets) s.write(frame(o)); };
const read = () => Object.fromEntries(fs.readdirSync(DIR).map((f) => [f, fs.readFileSync(DIR + f, 'utf8')]));
// what it shows is what it has read, a moment after the file changed, and then it says so (astro's content store)
let store = read();
let timer = null;
setInterval(() => {
  let now;
  try { now = read(); } catch { return; }
  if (timer || JSON.stringify(now) === JSON.stringify(store)) return;
  timer = setTimeout(() => {
    timer = null;
    const next = read();
    // changed and put back meanwhile (a new commit fetched under somebody's unsaved words): nothing to say
    if (JSON.stringify(next) === JSON.stringify(store)) return;
    store = next;
    fs.writeFileSync('store.json', String(Date.now()));
    tell({ type: 'full-reload', path: '*' });
  }, 60);
}, 15);
// a stylesheet is put in where the page stands (vite)
const css = () => { try { return fs.readFileSync('src/site.css', 'utf8'); } catch { return ''; } };
let style = css();
setInterval(() => { if (css() !== style) (style = css()), tell({ type: 'update', updates: [{ type: 'css-update', path: '/src/site.css' }] }); }, 15);
// as astro says why a page failed: to every page, a moment after its answer
const oops = (words) => ({ type: 'error', err: { name: 'Oops', message: 'Bad words: ' + words + ' in ' + process.cwd() + '/src/a.astro', stack: 'Error\\n    at file://' + process.cwd() + '/src/a.astro:1:2\\n    at /opt/else/where.js:3:4', id: process.cwd() + '/src/a.astro', loc: { file: process.cwd() + '/src/a.astro', line: 1, column: 2 }, frame: 'x', secret: process.cwd() } });
const server = http.createServer((req, res) => {
  const m = /^\\/blog\\/([a-z0-9-]+)\\/$/.exec(req.url);
  const bad = m && /BREAK [A-Z]+/.exec(store[m[1] + '.md']);
  if (bad) {
    res.on('close', () => setTimeout(() => tell(oops(bad[0])), 200));
    if (store[m[1] + '.md'].includes('HALFWAY')) return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><p>half<script type="module" src="/@vite/client"></script>');
    return res.writeHead(500, { 'Content-Type': 'text/html' }).end('<title>Oops</title><p>' + process.cwd() + '/src/a.astro</p>');
  }
  if (m) return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><pre>' + store[m[1] + '.md'] + '</pre>');
  if (req.url === '/say-reload') { tell({ type: 'full-reload', path: '*' }); return res.end('said'); }
  if (req.url === '/say-error') { tell(oops('OF NOBODY')); return res.end('said'); }
  res.writeHead(req.url === '/' ? 200 : 404).end('home');
});
server.on('upgrade', (req, socket) => {
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: ' + accept + '\\r\\n\\r\\n');
  socket.write(frame({ type: 'connected', compressed: req.headers['sec-websocket-extensions'] ?? null }));
  sockets.add(socket);
  socket.on('close', () => sockets.delete(socket));
  socket.on('error', () => {});
});
server.listen(Number(process.argv[2]), '127.0.0.1');
`;
const HTML = { Accept: 'text/html' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, ok) => {
  for (const end = Date.now() + 5000; !(await ok()); await sleep(20)) assert.ok(Date.now() < end, what);
};

describe('two people previewing at once', () => {
  let fx, srv, origin;
  before(async () => {
    fx = makeFixture({ checks: false });
    fs.appendFileSync(path.join(fx.site, '.gitignore'), '\nstore.json\n');
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Ignore');
    const fake = path.join(fx.run, 'fake-dev.mjs');
    fs.writeFileSync(fake, FAKE_DEV);
    const port = await freePort();
    const lo = (await freePort()) | 1;
    origin = `http://127.0.0.1:${port}`;
    srv = await startServer(fx, { overrides: { preview: { origin, port, command: [process.execPath, fake, '{port}'], ports: [lo, Math.min(lo + 40, 65535)], settleFile: 'store.json', settleMs: 2000, warm: false } } });
  });
  after(() => srv.close());

  /** A person with a browser tab on the preview of `entry`: it loads the page, and again whenever it is told to. */
  async function person(entry, role = 'editor') {
    const c = await as(srv, role);
    const version = (await c.get(`/collections/posts/entries/${entry}`)).json.version;
    const saved = fs.readFileSync(path.join(fx.site, `src/content/blog/${entry}.md`), 'utf8');
    const to = `/markstage/preview/posts/${entry}/`;
    const ticket = /name="ticket" value="([^"]+)"/.exec((await c.get((await c.get(origin + to, { headers: HTML })).headers.get('location'))).text)[1];
    await c.post(`${origin}/markstage/preview-enter`, new URLSearchParams({ ticket }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    const address = origin + (await c.get(origin + to, { headers: HTML })).headers.get('location');
    const tab = { c, loads: 0, text: '', said: [], socket: null, errors: () => tab.said.filter((m) => m.type === 'error') };
    const listen = () =>
      new Promise((resolve) => {
        const { port } = new URL(origin);
        const s = net.connect(port, '127.0.0.1', () =>
          s.write(`GET /?token=x HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: ${origin}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Extensions: permessage-deflate\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nCookie: ${[...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ')}\r\n\r\n`));
        tab.socket = s;
        s.on('error', () => {});
        const f = messageFilter((m) => {
          tab.said.push(m);
          if (m.type === 'connected') resolve();
          if (m.type === 'full-reload' && tab.socket === s) s.destroy(), void load();
          return true;
        });
        s.on('data', (d) => f(d));
      });
    async function load() {
      tab.socket?.destroy();
      tab.text = (await c.get(address, { headers: HTML })).text;
      tab.loads++;
      await listen();
    }
    tab.push = (words) => c.put(`/preview/posts/${entry}/state`, { baseVersion: version, source: `${saved}\n\n${words}\n` });
    tab.drop = () => c.del(`/preview/posts/${entry}/state`);
    tab.open = load;
    tab.close = () => tab.socket?.destroy();
    return tab;
  }

  test('one of them with unsaved words: each page loads once, and shows its own', async () => {
    const [a, b] = [await person('hello-world'), await person('bob-draft')];
    await b.push('THEIRS, UNSAVED');
    await b.open();
    await a.open();
    await sleep(2500);
    assert.ok(a.loads <= 2 && b.loads <= 2, `loaded ${a.loads} and ${b.loads} times in 2.5 s`);
    const loads = [a.loads, b.loads];
    await sleep(1000);
    assert.deepEqual([a.loads, b.loads], loads, 'and they stay');
    assert.match(b.text, /THEIRS, UNSAVED/);
    assert.doesNotMatch(a.text, /THEIRS/);
    a.close();
    b.close();
  });

  test('on the same entry, each with words of their own; each one’s changes reach their page and only that one', async () => {
    const [a, b] = [await person('hello-world'), await person('hello-world')];
    await a.push('WORDS OF A');
    await b.push('WORDS OF B');
    await Promise.all([a.open(), b.open()]);
    await sleep(1500);
    const loads = [a.loads, b.loads];
    assert.ok(loads.every((n) => n <= 2), `loaded ${loads} times`);
    for (const [one, two, words] of [[a, b, 'A AGAIN'], [b, a, 'B AGAIN'], [a, b, 'A ONCE MORE']]) {
      const [mine, other] = [one.loads, two.loads];
      await one.push(words);
      await until(`${words} is on the page`, () => one.text.includes(words));
      await sleep(700);
      assert.equal(one.loads, mine + 1);
      assert.equal(two.loads, other, 'the other page is left alone');
      assert.ok(!two.text.includes(words));
    }
    // dropped: the page goes back to what is saved, also when the clone shows somebody else's now
    await b.open();
    await a.drop();
    await until('the saved page', () => !a.text.includes('A ONCE MORE'));
    assert.match(b.text, /B AGAIN/);
    a.close();
    b.close();
  });

  test('a save reaches both pages, and a reload the dev server asks for itself is passed on', async () => {
    const [a, b] = [await person('hello-world'), await person('bob-draft')];
    await a.push('STILL MINE');
    await a.open();
    await b.open();
    await sleep(500);
    const e = await b.c.get('/collections/posts/entries/bob-draft/source');
    const r = await b.c.put('/collections/posts/entries/bob-draft/source', { version: e.json.version, source: `${e.json.source}\nSAVED NOW\n` });
    assert.equal(r.status, 200, r.text);
    await b.open(); // the clone takes the new commit with the next page it shows
    await until('the save is on the page', () => b.text.includes('SAVED NOW'));
    await sleep(1500);
    const loads = [a.loads, b.loads];
    await sleep(800);
    assert.deepEqual([a.loads, b.loads], loads, 'and then they stay');
    assert.match(a.text, /STILL MINE/);
    // nothing changed hands for a while: what the dev server says is its own (its packages were built again, say)
    srv.app.preview.site.changedAt -= 60_000;
    await fetch(`http://127.0.0.1:${srv.app.preview.site.port}/say-reload`);
    await until('both were told', () => a.loads === loads[0] + 1 && b.loads === loads[1] + 1);
    a.close();
    b.close();
  });

  test('a stylesheet committed while the clone shows somebody else’s words: the other page loads again, once', async () => {
    const [a, b] = [await person('hello-world'), await person('bob-draft')];
    await a.push('A HOLDS THESE');
    await b.open();
    await a.open();
    await sleep(800);
    const loads = [a.loads, b.loads];
    fs.writeFileSync(path.join(fx.site, 'src/site.css'), `p { color: red } /* ${Math.random()} */\n`);
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'A colour');
    await a.open(); // the clone takes the new commit, and shows A's words as before
    await until('the other page has the stylesheet', () => b.loads > loads[1]);
    await sleep(1500);
    const then = [a.loads, b.loads];
    assert.ok(then[0] <= loads[0] + 3 && then[1] <= loads[1] + 2, `loaded again ${then[0] - loads[0]} and ${then[1] - loads[1]} times`);
    await sleep(1000);
    assert.deepEqual([a.loads, b.loads], then, 'and then they stay');
    a.close();
    b.close();
  });

  test('why a page failed is told to the person whose page it is, without this server’s folders, and to nobody else', async () => {
    const [a, b] = [await person('hello-world'), await person('bob-draft')];
    await b.open();
    for (const words of ['BREAK ONE', 'BREAK TWO HALFWAY']) {
      a.said.length = b.said.length = 0;
      await a.push(words);
      // the clone is wanted back at once by the other
      await Promise.all([a.open(), b.open()]);
      await until('they are told', () => a.errors().length > 0);
      await sleep(600);
      assert.equal(a.errors().length, 1);
      const [{ err }] = a.errors();
      assert.equal(err.message, `Bad words: ${words.slice(0, 9)} in src/a.astro`);
      assert.deepEqual([err.id, err.loc.file, err.stack], ['src/a.astro', 'src/a.astro', 'Error\n    at src/a.astro:1:2']);
      assert.ok(!JSON.stringify(a.said).includes(fx.run) && !a.text.includes(fx.run), 'no folder of the server');
      assert.deepEqual(b.errors(), []);
    }
    await a.drop();
    a.close();
    b.close();
  });

  test('an error that is not about the page this person just loaded is not passed on, whatever the clone shows and however long after', async () => {
    const b = await person('bob-draft');
    const say = () => fetch(`http://127.0.0.1:${srv.app.preview.site.port}/say-error`);
    // the clone shows their own state, just now and long after the last change
    for (const ago of [0, 60_000]) {
      await b.open();
      await sleep(500);
      b.said.length = 0;
      srv.app.preview.site.changedAt -= ago;
      await say();
      await sleep(300);
      assert.deepEqual(b.errors(), [], `${ago / 1000} s after`);
    }
    b.close();
  });

  test('a page’s socket ends with the right to it: signed out, turned off, another role; nobody else’s', async () => {
    const owner = await as(srv, 'owner');
    const stays = await person('bob-draft');
    await stays.open();
    const ends = {
      'signed out': (p) => p.c.post('/auth/logout', {}),
      'turned off': (p) => owner.patch(`/users/${p.c.user.id}`, { disabled: true }),
      'another role': (p) => owner.patch(`/users/${p.c.user.id}`, { role: 'contributor' }),
    };
    for (const [why, end] of Object.entries(ends)) {
      const p = await person('hello-world');
      await p.open();
      let closed = false;
      p.socket.on('close', () => (closed = true));
      await sleep(300);
      assert.equal(closed, false);
      const r = await end(p);
      assert.ok(r.status < 300, r.text);
      await until(`closed: ${why}`, () => closed);
    }
    assert.equal(stays.socket.destroyed, false);
    stays.close();
  });

  test('a socket that is refused is closed for good, also when the other side keeps its end open', async () => {
    const { port } = new URL(origin);
    const s = net.connect({ port: Number(port), host: '127.0.0.1', allowHalfOpen: true });
    let got = '';
    let closed = false;
    s.on('data', (d) => (got += d));
    s.on('error', () => {});
    s.on('close', () => (closed = true));
    s.write(`GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: ${origin}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: eA==\r\n\r\n`);
    await until('the answer', () => got.includes('401'));
    await until('closed', () => (closed || s.write('x'), closed));
  });

  test('the dev server is not asked for a compressed socket, which could not be read', async () => {
    const a = await person('hello-world');
    await a.open();
    assert.equal(a.said[0].compressed, null);
    a.close();
  });

  test('the server stops while somebody has a preview page open', async () => {
    const a = await person('hello-world');
    await a.open();
    const stopped = await Promise.race([srv.app.preview.close().then(() => true), sleep(8000)]);
    a.close();
    assert.equal(stopped, true);
  });
});

describe('the dev server’s messages, read on their way', () => {
  const HEAD = Buffer.from('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n\r\n');
  const all = (filter, bytes, size) => {
    const out = [];
    for (let i = 0; i < bytes.length; i += size) out.push(filter(bytes.subarray(i, i + size)));
    return Buffer.concat(out);
  };
  const seen = [];
  const keep = (m) => (seen.push(m), m.keep !== false);

  test('whole, in pieces of any size, small and large: only the ones let go are missing', () => {
    const long = { keep: true, text: 'é'.repeat(50_000) };
    const list = [{ keep: true, n: 1 }, { keep: false, n: 2 }, long, { keep: false, text: 'x'.repeat(300) }, { keep: true, n: 5 }];
    const bytes = Buffer.concat([HEAD, ...list.map((m) => textFrame(m))]);
    const want = Buffer.concat([HEAD, ...list.filter((m) => m.keep).map((m) => textFrame(m))]);
    for (const size of [1, 7, 64, 4096, bytes.length]) {
      seen.length = 0;
      assert.ok(all(messageFilter(keep), bytes, size).equals(want), `pieces of ${size}`);
      assert.equal(seen.length, list.length);
    }
  });

  test('what is no message of its own passes as it is: pings, parts, bytes, text that is not JSON, another answer', () => {
    const ping = Buffer.from([0x89, 0x02, 1, 2]);
    const part = Buffer.from([0x01, 0x03, 0x7b, 0x22, 0x61]);
    const end = Buffer.from([0x80, 0x03, 0x22, 0x3a, 0x31]);
    const words = Buffer.from([0x81, 0x02, 0x68, 0x69]);
    const bytes = Buffer.concat([HEAD, ping, part, end, Buffer.from([0x82, 0x01, 9]), words, textFrame({ keep: false })]);
    for (const size of [1, 5, 1000]) assert.ok(all(messageFilter(keep), bytes, size).equals(bytes.subarray(0, bytes.length - textFrame({ keep: false }).length)));
    const no = Buffer.from('HTTP/1.1 404 Not Found\r\nContent-Length: 2\r\n\r\nno');
    assert.ok(all(messageFilter(keep), no, 3).equals(no));
    // masked or with an extension: not something a server sends here, so nothing after it is read
    const odd = Buffer.concat([HEAD, Buffer.from([0xc1, 0x01, 0x00]), textFrame({ keep: false })]);
    assert.ok(all(messageFilter(keep), odd, 4).equals(odd));
  });
});
