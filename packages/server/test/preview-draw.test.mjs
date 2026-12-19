// The page with unsaved changes (issue #35, src/preview/draw.mjs): POST preview/:c/:id/draw. A draft is checked as a
// save is, drawn by the preview's dev server in memory, given to the person who sent it and to nobody else; nothing
// is written. The stand-in dev server answers the address packages/astro/src/draft-draw.mjs answers (tested there
// with a real `astro dev`), and only for the key it was started with.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { as, client, freePort, makeFixture, startServer, testPassword } from './helpers.mjs';
import { oddPort, startProcess, stopAll } from './two-process.mjs';

const FAKE_DEV = `import fs from 'node:fs';
import http from 'node:http';
const key = process.env.MARKSTAGE_DRAW_KEY;
const note = (o) => fs.appendFileSync(process.env.DRAW_LOG, JSON.stringify(o) + '\\n');
const draw = (d) => '<!doctype html><title>' + d.title + '</title>' + d.sections.map((s, i) => '<section data-ms-section="' + i + '">' + s.value.heading + '</section>').join('');
http.createServer((req, res) => {
  const json = (status, o) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(o));
  if (req.url.startsWith('/__markstage')) {
    let t = '';
    req.on('data', (c) => (t += c));
    return req.on('end', async () => {
      if (!key || req.headers['x-markstage-draw-key'] !== key) return json(404, { error: 'not-found' });
      const b = JSON.parse(t);
      const h = b.data.sections[0]?.value.heading ?? '';
      note({ at: 'start', path: b.path, id: b.id, heading: h });
      if (h.startsWith('SLOW')) await new Promise((r) => setTimeout(r, 400));
      note({ at: 'end', heading: h });
      if (h === 'DEAD') return process.exit(1);
      if (h === 'FULL') return json(429, { error: 'busy' });
      if (h === 'BROKE FIRST') return json(200, { status: 500, html: '', used: false, problem: null });
      if (h === 'OLD SITE') return res.writeHead(404, { 'Content-Type': 'text/html' }).end('<h1>404</h1>');
      if (h === 'NOT ASKED FOR') return json(200, { status: 200, html: draw(b.data), used: false, problem: null });
      if (h === 'BREAK') return json(200, { status: 500, html: 'stack', used: true, problem: process.cwd() + '/src/x.astro: broken' });
      json(200, { status: 200, html: draw(b.data), used: true, problem: null });
    });
  }
  for (const f of fs.readdirSync('src/content/pages')) {
    const d = JSON.parse(fs.readFileSync('src/content/pages/' + f, 'utf8'));
    if (d.uri === req.url) return res.writeHead(200, { 'Content-Type': 'text/html' }).end(draw(d));
  }
  res.writeHead(200).end('home');
}).listen(Number(process.argv[2]), '127.0.0.1');
`;
const PAGE = (title, uri, heading) => `${JSON.stringify({ title, uri, sections: [{ discriminant: 'hero', value: { heading } }, { discriminant: 'cards', value: { heading: 'Cards' } }] }, null, 2)}\n`;
const CONFIG = `export default {
  collections: [
    { id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/blog', hasStatus: true, url: '/blog/{id}/' },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', url: '{uri}' },
  ],
  locks: { pages: { cards: ['move', 'remove'] } },
};
`;

function fixture() {
  const fx = makeFixture({ checks: false });
  fs.writeFileSync(path.join(fx.site, 'markstage.config.mjs'), CONFIG);
  fs.writeFileSync(path.join(fx.site, 'src/content/pages/about.json'), PAGE('About', '/about/', 'We are here'));
  fs.writeFileSync(path.join(fx.site, 'src/content/pages/team.json'), PAGE('Team', '/team/', 'The team'));
  fx.git('add', '-A');
  fx.git('commit', '-q', '-m', 'Pages');
  fx.fake = path.join(fx.run, 'fake-dev.mjs');
  fx.log = path.join(fx.run, 'draws.log');
  fs.writeFileSync(fx.fake, FAKE_DEV);
  fs.writeFileSync(fx.log, '');
  fx.draws = () => fs.readFileSync(fx.log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return fx;
}
const previewOf = async (fx) => {
  const port = await freePort();
  const lo = (await freePort()) | 1;
  const dir = path.join(fx.run, 'preview-real');
  fs.mkdirSync(dir);
  fs.symlinkSync(dir, path.join(fx.run, 'preview-link'));
  return { dir: path.join(fx.run, 'preview-link'), origin: `http://127.0.0.1:${port}`, port, command: [process.execPath, fx.fake, '{port}'], ports: [lo, Math.min(lo + 40, 65535)], settleFile: null, settleMs: 50, warm: false, env: { DRAW_LOG: fx.log } };
};
/** Signs `c` in on the preview origin as a browser is, and opens `to` there: its page. */
async function enterPreview(srv, c, origin, to) {
  const HTML = { Accept: 'text/html' };
  const first = await c.get(origin + to, { headers: HTML });
  const ticket = /name="ticket" value="([^"]+)"/.exec((await c.get(first.headers.get('location'))).text)[1];
  await c.post(`${origin}/markstage/preview-enter`, new URLSearchParams({ ticket }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const sel = await c.get(origin + to, { headers: HTML });
  assert.equal(sel.status, 303);
  return { page: await c.get(origin + sel.headers.get('location'), { headers: HTML }) };
}
const heading = (value, n = 0) => ({ op: 'set', path: `sections.${n}.value.heading`, value });

describe('the page with unsaved changes', () => {
  let fx, srv, ed, pv;
  const version = async (id = 'about', who = ed) => (await who.get(`/collections/pages/entries/${id}`)).json.version;
  const draw = async (changes, { who = ed, id = 'about', baseVersion, ...opts } = {}) => who.post(`/preview/pages/${id}/draw`, { baseVersion: baseVersion ?? (await version(id)), changes }, opts);

  before(async () => {
    fx = fixture();
    pv = await previewOf(fx);
    srv = await startServer(fx, { overrides: { collections: [], preview: pv } });
    ed = await as(srv, 'editor');
  });
  after(() => srv.close());

  /** Every row of every table but the sign-in's and the audit's, to see that a draft left nothing behind. */
  const database = () => {
    const out = {};
    for (const { name } of srv.app.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
      const rows = JSON.stringify(srv.app.db.prepare(`SELECT * FROM "${name}"`).all());
      assert.doesNotMatch(rows, /Unsaved words/, `the draft is in the table ${name}`);
      if (['preview_states', 'autosaves', 'kv', 'audit'].includes(name)) out[name] = rows;
    }
    return out;
  };
  const filesWith = (dir, word) =>
    fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && fs.readFileSync(path.join(e.parentPath, e.name)).includes(word)).map((e) => path.join(e.parentPath, e.name)).filter((f) => f !== fx.log);

  test('the page comes back as it would be; nothing is written to the repo, the clone, git or the database', async () => {
    assert.equal((await draw([])).json?.used, true);
    const before = { head: fx.git('rev-parse', 'HEAD'), status: fx.git('status', '--porcelain'), db: database() };
    const r = await draw([heading('Unsaved words')]);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.json.used, true);
    assert.match(r.json.html, /Unsaved words/);
    assert.deepEqual({ head: fx.git('rev-parse', 'HEAD'), status: fx.git('status', '--porcelain'), db: database() }, before);
    assert.deepEqual([...filesWith(fx.site, 'Unsaved words'), ...filesWith(fx.data, 'Unsaved words')], []);
    assert.match((await draw([])).json.html, /We are here/, 'no changes: the page as saved');
    assert.deepEqual(fx.draws().at(-1).heading, 'We are here');
    assert.equal(fx.draws().at(-2).path, '/about/');
  });

  test('only a person who may edit the page: signed in, with the right, from the CMS, with the token', async () => {
    const v = await version();
    const n = fx.draws().length;
    const anon = client(srv.base);
    assert.equal((await draw([heading('x')], { who: anon, baseVersion: v })).status, 401);
    for (const role of ['author', 'contributor']) assert.equal((await draw([heading('x')], { who: await as(srv, role), baseVersion: v })).status, 403, role);
    assert.equal((await draw([heading('x')], { noCsrf: true })).status, 403);
    assert.equal((await draw([heading('x')], { noOrigin: true })).status, 403);
    assert.equal((await draw([heading('x')], { noOrigin: true, headers: { Origin: 'https://evil.example' } })).status, 403);
    // no address shows a draft: there is nothing to GET
    assert.equal((await ed.get('/preview/pages/about/draw')).status, 405);
    assert.equal(fx.draws().length, n, 'none of them was drawn');
  });

  test('the rules of a save: locks, code on the page, unsafe links, the address, an old version', async () => {
    const n = fx.draws().length;
    const refused = async (changes, status, opts) => {
      const r = await draw(changes, opts);
      assert.equal(r.status, status, r.text);
      const s = await ed.put('/collections/pages/entries/about', { version: opts?.baseVersion ?? (await version()), changes });
      assert.equal(s.status, status, `a save says the same: ${s.text}`);
    };
    await refused([{ op: 'remove', path: 'sections.1' }], 423);
    await refused([{ op: 'set', path: 'codeInjection', value: { head: '<script>1</script>' } }], 403);
    await refused([{ op: 'set', path: 'sections.0.value.url', value: 'javascript:alert(1)' }], 422);
    await refused([{ op: 'set', path: 'uri', value: '/other/' }], 422);
    await refused([heading('x')], 409, { baseVersion: 'old' });
    assert.equal((await ed.post('/preview/pages/about/draw', { baseVersion: await version(), source: '{}' })).status, 400, 'changes only');
    assert.equal((await ed.post('/preview/posts/hello-world/draw', { baseVersion: 'x', changes: [] })).status, 409, 'pages made of fields only');
    assert.equal((await draw([], { id: 'nope', baseVersion: 'x' })).status, 404);
    assert.equal(fx.draws().length, n, 'none of them was drawn');
  });

  test('a draft too large is refused before it is drawn', async () => {
    const n = fx.draws().length;
    const r = await draw([heading('x'.repeat(2.2 * 1024 * 1024))]);
    assert.equal(r.status, 413);
    assert.equal(fx.draws().length, n);
  });

  test('a site that does not show unsaved changes: used is false, and no page is sent', async () => {
    for (const h of ['NOT ASKED FOR', 'OLD SITE']) {
      const r = await draw([heading(h)]);
      assert.equal(r.status, 200, r.text);
      assert.deepEqual(r.json, { used: false });
    }
  });

  test('a page that fails to draw: said in words, without the server’s folders', async () => {
    const r = await draw([heading('BREAK')]);
    assert.equal(r.status, 422);
    assert.equal(r.json.error, 'not-drawn');
    assert.match(r.json.message, /src\/x\.astro: broken/);
    assert.ok(!r.text.includes(fx.data) && !r.text.includes('/preview/site'), r.text);
  });

  test('a preview server that dies: refused in words, and the next one is drawn again', async () => {
    const r = await draw([heading('DEAD')]);
    assert.equal(r.status, 503);
    const next = await draw([heading('Back again')]);
    assert.equal(next.status, 200, next.text);
    assert.match(next.json.html, /Back again/);
  });

  test('two people at once each get their own words', async () => {
    const other = await as(srv, 'editor');
    const [a, b] = await Promise.all([draw([heading('SLOW words of A')]), draw([heading('Words of B')], { who: other })]);
    assert.match(a.json.html, /words of A/);
    assert.doesNotMatch(a.json.html, /of B/);
    assert.match(b.json.html, /Words of B/);
    assert.doesNotMatch(b.json.html, /of A/);
    assert.match((await draw([], { who: other })).json.html, /We are here/);
  });

  test('one waits per person and page: a newer one takes its place and is the one drawn', async () => {
    await draw([]);
    const n = fx.draws().length;
    const v = await version();
    const send = (w) => draw([heading(w)], { baseVersion: v });
    const first = send('SLOW 1');
    await new Promise((r) => setTimeout(r, 150));
    const second = send('Second');
    await new Promise((r) => setTimeout(r, 50));
    const third = send('Third');
    assert.equal((await second).status, 409);
    assert.equal((await second).json.error, 'superseded');
    assert.match((await third).json.html, /Third/);
    assert.match((await first).json.html, /SLOW 1/);
    assert.deepEqual(fx.draws().slice(n).filter((d) => d.at === 'start').map((d) => d.heading), ['SLOW 1', 'Third']);
  });

  test('one the browser gave up on is not drawn, and the queue goes on', async () => {
    const v = await version();
    const n = fx.draws().length;
    const slow = draw([heading('SLOW first')], { baseVersion: v });
    await new Promise((r) => setTimeout(r, 100));
    const other = await as(srv, 'editor');
    const gone = new AbortController();
    const left = fetch(`${srv.base}/markstage/api/preview/pages/team/draw`, {
      method: 'POST',
      signal: gone.signal,
      headers: { Origin: srv.base, 'Content-Type': 'application/json', 'X-CSRF-Token': other.csrf, Cookie: [...other.cookies].map(([k, x]) => `${k}=${x}`).join('; ') },
      body: JSON.stringify({ baseVersion: await version('team'), changes: [heading('Nobody waits')] }),
    }).catch(() => null);
    await new Promise((r) => setTimeout(r, 80));
    gone.abort();
    await left;
    await slow;
    assert.match((await draw([heading('After')])).json.html, /After/);
    assert.ok(!fx.draws().slice(n).some((d) => d.heading === 'Nobody waits'));
  });

  test('given up on while they are drawn: no more are drawn at once, and the next is drawn after', async () => {
    const v = await version();
    const n = fx.draws().length;
    for (let i = 0; i < 20; i++) {
      const gone = new AbortController();
      const left = fetch(`${srv.base}/markstage/api/preview/pages/about/draw`, {
        method: 'POST',
        signal: gone.signal,
        headers: { Origin: srv.base, 'Content-Type': 'application/json', 'X-CSRF-Token': ed.csrf, Cookie: [...ed.cookies].map(([k, x]) => `${k}=${x}`).join('; ') },
        body: JSON.stringify({ baseVersion: v, changes: [heading(`SLOW ${i}`)] }),
      }).catch(() => null);
      await new Promise((r) => setTimeout(r, 80));
      gone.abort();
      await left;
    }
    assert.match((await draw([heading('After them')])).json.html, /After them/);
    let now = 0;
    let max = 0;
    const list = fx.draws().slice(n);
    for (const d of list) max = Math.max(max, (now += d.at === 'start' ? 1 : -1));
    assert.equal(max, 1, `${max} drawn at once`);
    assert.equal(now, 0);
    assert.equal(list.at(-1).heading, 'After them');
    assert.deepEqual([srv.app.preview.draw.jobs.size, srv.app.preview.draw.places.size], [0, 0]);
  });

  test('a dev server still busy with pages given up on: asked again in a while; a page that broke at once is not one that never asks', async () => {
    const r = await draw([heading('FULL')]);
    assert.deepEqual([r.status, r.json.error], [429, 'busy']);
    const b = await draw([heading('BROKE FIRST')]);
    assert.deepEqual([b.status, b.json.error], [422, 'not-drawn']);
  });

  test('the dev server’s address for it is closed on the preview origin, signed in or not', async () => {
    for (const p of ['/__markstage/draw', '/__MARKSTAGE/draw', '/%5f%5fmarkstage/draw', '/x/../__markstage/draw']) {
      const r = await ed.post(pv.origin + p, { path: '/about/', collection: 'pages', id: 'about', data: {} });
      assert.notEqual(r.status, 200, p);
    }
    const key = srv.app.preview.site.drawKey;
    assert.ok(key.length >= 40);
    assert.ok(!(await ed.get('/preview/pages/about')).text.includes(key));
  });

  test('an address that is not a page of the site is never asked of the dev server', async () => {
    const uris = ['/__open-in-editor?file=no-such-file', '/__open-in-editor/', '/%5f%5fopen-in-editor/', '/%255f%255fopen-in-editor/', '//__open-in-editor/', '/@fs/etc/hosts', '/%40fs/etc/hosts', '/about/?x=1', '/about/#x', '/x/../__inspect/'];
    const files = uris.map((uri, i) => [`odd${i}`, uri]);
    for (const [id, uri] of files) fs.writeFileSync(path.join(fx.site, `src/content/pages/${id}.json`), PAGE(id, uri, id));
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'Odd addresses');
    const n = fx.draws().length;
    for (const [id, uri] of files) {
      const r = await draw([heading('x')], { id });
      assert.equal(r.status, 409, `${uri}: ${r.text.slice(0, 200)}`);
      assert.equal(r.json.error, 'no-url', uri);
    }
    assert.equal(fx.draws().length, n);
  });

  test('somebody else’s open preview stays theirs: their unsaved words are back after a drawing, and still follow them', async () => {
    const other = await as(srv, 'editor');
    const file = path.join(srv.config.preview.dir, 'site/src/content/pages/team.json');
    const on = async (words) => {
      for (const end = Date.now() + 4000; !fs.readFileSync(file, 'utf8').includes(words); await new Promise((r) => setTimeout(r, 30))) assert.ok(Date.now() < end, `the preview shows "${words}": ${fs.readFileSync(file, 'utf8').slice(0, 200)}`);
    };
    const v = await version('team');
    const push = (words) => other.put('/preview/pages/team/state', { baseVersion: v, changes: [heading(words)] });
    assert.equal((await push('First of theirs')).status, 200);
    const { page } = await enterPreview(srv, other, pv.origin, '/markstage/preview/pages/team/');
    assert.match(page.text, /First of theirs/);
    const r = await draw([heading('Mine')]);
    assert.match(r.json.html, /Mine/);
    await on('First of theirs');
    // three at once, one of them given back its slot by a newer one
    await Promise.all(['SLOW a', 'b', 'c'].map((w) => draw([heading(w)])));
    await on('First of theirs');
    assert.equal((await push('Second of theirs')).status, 200);
    await on('Second of theirs');
    // what they dropped is not put back
    await other.del('/preview/pages/team/state');
    await on('The team');
    await draw([heading('Mine again')]);
    await new Promise((f) => setTimeout(f, 200));
    await on('The team');
  });

  test('why a page does not draw names its file, not the folder it stands in, also one reached by a link', async () => {
    const r = await draw([heading('BREAK')]);
    assert.equal(r.status, 422);
    assert.ok(r.json.message.endsWith(' src/x.astro: broken'), r.json.message);
  });

  test('the limits: 3 pages per person wait at a time', async () => {
    const ids = ['p1', 'p2', 'p3', 'p4', 'p5'];
    for (const id of ids) fs.writeFileSync(path.join(fx.site, `src/content/pages/${id}.json`), PAGE(id, `/${id}/`, id));
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'More pages');
    const versions = await Promise.all(ids.map((id) => version(id)));
    const all = await Promise.all(ids.map((id, i) => draw([heading(`SLOW ${id}`)], { id, baseVersion: versions[i] })));
    const by = (s) => all.filter((r) => r.status === s).length;
    assert.deepEqual([by(200), by(429)], [3, 2], JSON.stringify(all.map((r) => r.status)));
  });
});

describe('the page with unsaved changes, with the site’s own check (validate)', () => {
  let fx, srv, log;
  const checks = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ids = ['about', 'team', 'p1', 'p2', 'p3', 'p4', 'p5'];
  const ask = (who, id, baseVersion, word, signal) =>
    fetch(`${srv.base}/markstage/api/preview/pages/${id}/draw`, {
      method: 'POST',
      signal,
      headers: { Origin: srv.base, 'Content-Type': 'application/json', 'X-CSRF-Token': who.csrf, Cookie: [...who.cookies].map(([k, x]) => `${k}=${x}`).join('; ') },
      body: JSON.stringify({ baseVersion, changes: [heading(word)] }),
    }).then(async (r) => ({ status: r.status, json: await r.json() }), () => ({ status: 0 }));
  const versionOf = async (who, id) => (await who.get(`/collections/pages/entries/${id}`)).json.version;
  /** The most checks that ran at one moment. */
  const most = (list) => {
    let now = 0;
    let max = 0;
    for (const e of list) max = Math.max(max, (now += e.at === 'start' ? 1 : -1));
    assert.equal(now, 0, 'every check ended');
    return max;
  };

  before(async () => {
    fx = fixture();
    for (const id of ids.slice(2)) fs.writeFileSync(path.join(fx.site, `src/content/pages/${id}.json`), PAGE(id, `/${id}/`, id));
    fx.git('add', '-A');
    fx.git('commit', '-q', '-m', 'More pages');
    log = path.join(fx.run, 'checks.log');
    fs.writeFileSync(log, '');
    const check = path.join(fx.run, 'check.mjs');
    fs.writeFileSync(check, `import fs from 'node:fs';
const note = (at, heading) => fs.appendFileSync(process.env.CHECK_LOG, JSON.stringify({ at, heading }) + '\\n');
let t = '';
process.stdin.on('data', (c) => (t += c)).on('end', () => {
  const { heading } = JSON.parse(t).sections[0].value;
  note('start', heading);
  setTimeout(() => {
    note('end', heading);
    if (heading === 'NO') console.log('Not this one');
    process.exit(heading === 'NO' ? 1 : 0);
  }, 250);
});
`);
    srv = await startServer(fx, { overrides: { collections: [], preview: await previewOf(fx), commands: { build: ['true'], deploy: ['true'], env: { CHECK_LOG: log } }, validate: { command: [process.execPath, check], timeoutSeconds: 20 } } });
  });
  after(() => srv.close());

  test('forty at once from one person: one check at a time, the last one drawn, and the slot is free after', async () => {
    const ed = await as(srv, 'editor');
    const v = await versionOf(ed, 'about');
    await ask(ed, 'about', v, 'We are here');
    const n = checks().length;
    const all = await Promise.all(Array.from({ length: 40 }, (_, i) => ask(ed, 'about', v, `Word ${i}`)));
    const done = checks().slice(n);
    assert.equal(most(done), 1);
    assert.ok(done.length / 2 <= 3, `${done.length / 2} checks ran`);
    const by = (s) => all.filter((r) => r.status === s).length;
    assert.equal(by(200) + by(409), 40, JSON.stringify(all.map((r) => r.status)));
    assert.ok(by(200) >= 1 && all.filter((r) => r.status === 409).every((r) => r.json.error === 'superseded'));
    assert.equal((await ask(ed, 'about', v, 'After')).status, 200);
  });

  test('one person, many pages: over the limit is refused before any check', async () => {
    const ed = await as(srv, 'editor');
    const vs = await Promise.all(ids.map((id) => versionOf(ed, id)));
    const n = checks().length;
    const all = await Promise.all(ids.map((id, i) => ask(ed, id, vs[i], `Page ${id}`)));
    assert.deepEqual([200, 429].map((s) => all.filter((r) => r.status === s).length), [3, 4]);
    assert.equal(checks().slice(n).length, 6, 'three checks, start and end');
    assert.equal(most(checks().slice(n)), 1);
  });

  test('many people: a few checks at once in all, and everybody gets an answer', async () => {
    const people = await Promise.all(Array.from({ length: 6 }, () => as(srv, 'editor')));
    const v = await versionOf(people[0], 'about');
    const n = checks().length;
    const all = await Promise.all(people.map((p, i) => ask(p, 'about', v, `Person ${i}`)));
    assert.deepEqual(all.map((r) => r.status), people.map(() => 200));
    const max = most(checks().slice(n));
    assert.ok(max > 1 && max <= 3, `${max} at once`);
  });

  test('one given up on before its check is not checked, and one refused gives its slot back', async () => {
    const ed = await as(srv, 'editor');
    const [a, t] = [await versionOf(ed, 'about'), await versionOf(ed, 'team')];
    const n = checks().length;
    const first = ask(ed, 'about', a, 'First');
    await sleep(120);
    const gone = new AbortController();
    const left = ask(ed, 'team', t, 'Nobody waits', gone.signal);
    await sleep(60);
    gone.abort();
    await Promise.all([first, left]);
    for (let i = 0; i < 4; i++) {
      const r = await ask(ed, 'team', t, 'NO');
      assert.equal(r.status, 422);
      assert.match(r.json.message, /Not this one/);
    }
    assert.equal((await ask(ed, 'team', t, 'Fine')).status, 200);
    assert.ok(!checks().slice(n).some((c) => c.heading === 'Nobody waits'));
    assert.equal(srv.app.preview.draw.jobs.size, 0);
  });
});

describe('the page with unsaved changes, with no preview', () => {
  test('a server without one says so', async () => {
    const fx = fixture();
    const srv = await startServer(fx, { overrides: { collections: [] } });
    try {
      const ed = await as(srv, 'editor');
      const v = (await ed.get('/collections/pages/entries/about')).json.version;
      const r = await ed.post('/preview/pages/about/draw', { baseVersion: v, changes: [] });
      assert.equal(r.status, 409);
      assert.equal(r.json.error, 'no-preview');
    } finally {
      await srv.close();
    }
  });
});

describe('the page with unsaved changes, with two server processes', () => {
  after(stopAll);
  test('the one without the preview passes it to the one that has it, which checks it again', { timeout: 90_000 }, async () => {
    const fx = fixture();
    const file = path.join(fx.data, 'config.json');
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    // one public address for both, as behind one proxy; the second is asked directly here, by its own port
    const [pa, pb] = [await oddPort(), await oddPort()];
    const origin = `http://127.0.0.1:${pa}`;
    fs.writeFileSync(file, JSON.stringify({ ...config, collections: [], publicOrigin: origin, allowedHosts: [`127.0.0.1:${pb}`], preview: await previewOf(fx) }));
    const user = { email: 'ed@example.test', role: 'editor', password: testPassword() };
    const author = { email: 'al@example.test', role: 'author', password: testPassword() };
    const a = await startProcess(fx, { seed: [user, author], port: pa });
    const b = await startProcess(fx, { port: pb });
    assert.deepEqual([a.role, b.role], ['primary', 'secondary']);
    const on = client(b.base, { origin });
    await on.login(user.email, user.password);
    const v = (await on.get('/collections/pages/entries/about')).json.version;
    const r = await on.post('/preview/pages/about/draw', { baseVersion: v, changes: [heading('From the other process')] });
    assert.equal(r.status, 200, r.text);
    assert.match(r.json.html, /From the other process/);
    const no = client(b.base, { origin });
    await no.login(author.email, author.password);
    assert.equal((await no.post('/preview/pages/about/draw', { baseVersion: v, changes: [] })).status, 403);
  });
});
