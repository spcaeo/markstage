// The page drawn with the pages editor's unsaved changes (issue #35) by a real `astro dev` of fixtures/draft-site:
// POST preview/:c/:id/draw answers with the page as it would be; nothing is written, and no other request sees it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { copySite, sha1, startDev } from './draft-support.mjs';

const HOME = 'src/content/pages/home.json';
/** what stands for a picture that cannot be read */
const BOX = /class="photo[^"]*" src="data:image\/svg\+xml,[^"]*"/;

describe('astro dev: the page with unsaved changes', { timeout: 180_000 }, () => {
  let site, dev, out;
  before(async () => {
    site = copySite();
    // before it starts: Vite starts again when this file changes
    fs.writeFileSync(site.file('.env'), 'TOKEN=only-for-the-server\n');
    dev = await startDev(site.dir);
  });
  after(async () => {
    await dev?.stop();
    site?.remove();
    if (out) fs.rmSync(out, { recursive: true });
  });

  const draw = async (id, changes, { version = sha1(site.read(`src/content/pages/${id}.json`)), headers = {}, body } = {}) => {
    const r = await fetch(`${dev.origin}/markstage/api/preview/pages/${id}/draw`, {
      method: 'POST',
      headers: { origin: dev.origin, 'content-type': 'application/json', ...headers },
      body: body ?? JSON.stringify({ baseVersion: version, changes }),
    });
    const type = r.headers.get('content-type') ?? '';
    return { status: r.status, cache: r.headers.get('cache-control'), json: type.includes('json') ? await r.json() : await r.text() };
  };
  /** What a drawing that failed answered, and the end of what the dev server wrote meanwhile. */
  const answered = (r) => `${JSON.stringify(r.json).slice(0, 300)}\n${dev.log().slice(-3000)}`;
  const tone = [{ op: 'set', path: 'sections.0.value.tone', value: 'dark' }];
  const ABOUT = 'src/content/pages/about.json';
  /** Saves `text` as the About page and waits until the site draws it so. */
  async function saveAbout(text) {
    const word = `At ${Math.random()}`;
    const data = JSON.parse(text);
    data.sections[0].value.lead = word;
    // on Linux Vite's file watcher misses the second of two writes within 50 ms, and the last one may be just before this
    await new Promise((r) => setTimeout(r, 200));
    fs.writeFileSync(site.file(ABOUT), JSON.stringify(data, null, 2));
    for (const end = Date.now() + 20_000; ; await new Promise((r) => setTimeout(r, 100))) {
      const html = await dev.page('/about/');
      if (html.includes(word)) return html;
      assert.ok(Date.now() < end, 'the saved page is drawn');
    }
  }
  const withPhoto = (text, photo) => {
    const data = JSON.parse(text);
    data.sections[0].value.photo = photo;
    return JSON.stringify(data);
  };

  test('the changed page comes back; the file, and the page everybody else gets, stay as they were', async () => {
    const before = site.read(HOME);
    const seen = await dev.page('/');
    assert.match(seen, /data-tone="light"/);
    const r = await draw('home', [...tone, { op: 'set', path: 'sections.1.value.variant', value: 'list' }, { op: 'insert', path: 'sections.1.value.items', index: 2, value: { title: 'Three' } }]);
    assert.equal(r.status, 200, answered(r));
    assert.equal(r.cache, 'no-store');
    assert.equal(r.json.used, true);
    assert.match(r.json.html, /data-tone="dark"/);
    assert.match(r.json.html, /cards--list/);
    assert.match(r.json.html, /Three/);
    // read through the schema: the default, and the date as a date
    assert.match(r.json.html, /data-align="left"/);
    assert.match(r.json.html, /2026-03-04T00:00:00\.000Z/);
    assert.equal(await dev.page('/'), seen);
    assert.equal(site.read(HOME), before);
  });

  test('no changes: the page as it is saved', async () => {
    const r = await draw('home', []);
    assert.equal(r.status, 200);
    assert.equal(r.json.used, true);
    const main = (h) => /<main>[\s\S]*<\/main>/.exec(h)[0];
    assert.equal(main(r.json.html), main(await dev.page('/')));
  });

  test('a picture next to the entry is read as Astro reads it; one that is not there is a grey box, and the rest is drawn', async () => {
    const r = await draw('home', [{ op: 'set', path: 'sections.0.value.photo', value: './photo.png' }]);
    assert.equal(r.status, 200, answered(r));
    const src = /class="photo[^"]*" src="([^"]+)"[^>]*width="2"/.exec(r.json.html)?.[1];
    assert.ok(src, r.json.html);
    assert.match((await fetch(new URL(src.replaceAll('&amp;', '&').replaceAll('&#38;', '&'), dev.origin))).headers.get('content-type'), /^image\/png/);
    const gone = await draw('home', [...tone, { op: 'set', path: 'sections.0.value.photo', value: './gone.png' }]);
    assert.equal(gone.status, 200, answered(gone));
    assert.match(gone.json.html, /data-tone="dark"/);
    assert.match(gone.json.html, BOX);
    // where the page draws an SVG's markup, the box is drawn so too
    const icon = await draw('home', [...tone, { op: 'set', path: 'sections.0.value.icon', value: './gone.svg' }]);
    assert.equal(icon.status, 200, answered(icon));
    assert.match(icon.json.html, /<svg[^>]* class="icon"[^>]*><path/);
  });

  test('a picture named as an import is (an alias of tsconfig or of Vite, "/src/…") is found as Astro finds it, saved or new', async () => {
    const names = ['~/assets/wide.png', '#pics/wide.png', '@media/wide.png', '/src/assets/wide.png', '../../assets/wide.png'];
    const photo = (html) => /class="photo[^"]*" src="([^"]+)"[^>]*width="2"/.exec(html)?.[1];
    for (const value of names) {
      const r = await draw('home', [{ op: 'set', path: 'sections.0.value.photo', value }]);
      assert.equal(r.status, 200, `${value}: ${answered(r)}`);
      assert.match(photo(r.json.html) ?? '', /src\/assets\/wide\.png/, value);
    }
    const was = site.read(ABOUT);
    try {
      for (const value of names.slice(0, 4)) {
        const saved = await saveAbout(withPhoto(was, value));
        const r = await draw('about', tone);
        assert.equal(r.status, 200, `${value}: ${answered(r)}`);
        assert.match(r.json.html, /data-tone="dark"/);
        assert.equal(photo(r.json.html), photo(saved), value);
        assert.ok(photo(saved), value);
      }
    } finally {
      await saveAbout(was);
      fs.writeFileSync(site.file(ABOUT), was);
    }
  });

  test('a saved picture Markstage would not read (a link out of the site) is drawn as it is saved; its name is nothing to a new one', async () => {
    const was = site.read(ABOUT);
    // removed in `after`: Astro's dev server keeps the list of every picture a page has used, and answers 500 for all
    // pages once one of them is gone
    out = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-draft-out-'));
    fs.copyFileSync(site.file('src/assets/wide.png'), path.join(out, 'shared.png'));
    fs.symlinkSync(path.join(out, 'shared.png'), site.file('src/content/pages/shared.png'));
    try {
      assert.match((await draw('about', [{ op: 'set', path: 'sections.0.value.photo', value: './shared.png' }])).json.html, BOX);
      await saveAbout(withPhoto(was, './shared.png'));
      const r = await draw('about', tone);
      assert.equal(r.status, 200);
      assert.match(r.json.html, /class="photo[^"]*" src="[^"]+shared\.png/);
      assert.doesNotMatch(r.json.html, BOX);
    } finally {
      await saveAbout(was);
      fs.writeFileSync(site.file(ABOUT), was);
    }
  });

  test('what stands for a picture is never run, nor read as anything but a picture', async () => {
    const ran = site.file('RAN');
    fs.writeFileSync(site.file('side.mjs'), `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(ran)}, 'x');\nexport default { src: '/PWNED', width: 1, height: 1, format: 'png' };\n`);
    fs.writeFileSync(site.file('src/content/pages/words.png'), 'TOKEN=only-for-the-server\n');
    fs.symlinkSync(site.file('side.mjs'), site.file('src/content/pages/link.png'));
    fs.mkdirSync(site.file('.hidden'));
    fs.copyFileSync(site.file('src/content/pages/photo.png'), site.file('.hidden/a.png'));
    fs.writeFileSync(site.file('src/assets/words.png'), 'TOKEN=only-for-the-server\n');
    fs.symlinkSync(site.file('side.mjs'), site.file('src/assets/link.png'));
    fs.symlinkSync(site.file('.env'), site.file('src/assets/env.png'));
    const said = new Set();
    for (const value of ['~/assets/link.png', '~/assets/env.png', '~/assets/words.png', '~/assets/gone.png', '~/../side.mjs', '~/../.env', '~/../.hidden/a.png', '~/assets/wide.png?raw', '@media/link.png', '@media/../../side.mjs', '/@fs/etc/x.png', '/dot.svg', '/src/assets/link.png', '/src/assets/gone.png', 'astro/package.json', 'virtual:x.png', 'node:fs', '../../../side.mjs', '../../../side.mjs?x=.png', './link.png', '../../../.env?raw', '../../../.env', './words.png', './photo.png?raw', '../../../.hidden/a.png', '../../../../package.json', '../../../../../../node_modules/astro/package.json', '%2e%2e/%2e%2e/%2e%2e/side.mjs', './gone.png']) {
      const r = await draw('home', [{ op: 'set', path: 'sections.0.value.photo', value }]);
      assert.equal(r.status, 200, `${value}: ${answered(r)}`);
      assert.doesNotMatch(JSON.stringify(r.json), /only-for-the-server|PWNED/, value);
      assert.match(r.json.html, BOX, value);
      said.add(r.json.html);
    }
    assert.equal(said.size, 1, `the same page whether the file is there or not`);
    assert.equal(fs.existsSync(ran), false, 'the file was run');
  });

  test('an SVG comes as a picture, its markup never in the page', async () => {
    fs.writeFileSync(site.file('src/content/pages/icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="4"><script>window.ran=1</script></svg>');
    const r = await draw('home', [{ op: 'set', path: 'sections.0.value.photo', value: './icon.svg' }]);
    assert.equal(r.status, 200, answered(r));
    assert.match(r.json.html, /class="photo[^"]*" src="[^"]+icon\.svg[^"]*"[^>]*width="3"/);
    assert.doesNotMatch(r.json.html, /window\.ran/);
  });

  test('an SVG the saved page draws by its markup is still drawn so; another one is not put in by its markup', async () => {
    const was = site.read('src/content/pages/about.json');
    const data = JSON.parse(was);
    for (const [f, id] of [['mark', 'saved-mark'], ['other', 'other-mark']]) fs.writeFileSync(site.file(`src/content/pages/${f}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="3" height="4"><g id="${id}"></g></svg>`);
    Object.assign(data.sections[0], { discriminant: 'hero', value: { heading: 'About', icon: './mark.svg' } });
    try {
      fs.writeFileSync(site.file('src/content/pages/about.json'), JSON.stringify(data, null, 2));
      for (const end = Date.now() + 20_000; !(await dev.page('/about/')).includes('saved-mark'); await new Promise((r) => setTimeout(r, 200))) assert.ok(Date.now() < end, 'the saved page has its SVG');
      const r = await draw('about', [{ op: 'set', path: 'sections.0.value.tone', value: 'dark' }]);
      assert.equal(r.status, 200, answered(r));
      assert.match(r.json.html, /data-tone="dark"/);
      assert.match(r.json.html, /<g id="saved-mark">/);
      const other = await draw('about', [{ op: 'set', path: 'sections.0.value.icon', value: './other.svg' }]);
      assert.equal(other.status, 422, JSON.stringify(other.json).slice(0, 300));
      assert.doesNotMatch(JSON.stringify(other.json), /other-mark/);
    } finally {
      fs.writeFileSync(site.file('src/content/pages/about.json'), was);
    }
  });

  test('a page whose address is one of the dev server’s own, or not a page, is not drawn', async () => {
    const was = site.read('src/content/pages/about.json');
    try {
      for (const uri of ['/__open-in-editor?file=no-such-file', '/%5f%5fopen-in-editor/', '//__open-in-editor/', '/@fs/etc/', '/about/?x=1', '/about/#x', '/markstage/api/collections']) {
        fs.writeFileSync(site.file('src/content/pages/about.json'), JSON.stringify({ ...JSON.parse(was), uri }, null, 2));
        const r = await draw('about', []);
        assert.equal(r.status, 409, `${uri}: ${JSON.stringify(r.json).slice(0, 200)}`);
        assert.equal(r.json.error, 'no-page', uri);
      }
    } finally {
      fs.writeFileSync(site.file('src/content/pages/about.json'), was);
    }
  });

  test('drawings and visits at the same time never mix', async () => {
    const words = ['red', 'green', 'blue'];
    const all = await Promise.all(words.flatMap((w) => [draw('home', [{ op: 'set', path: 'sections.0.value.heading', value: `Only ${w}` }]), dev.page('/'), dev.page('/about/')]));
    words.forEach((w, i) => {
      const [drawn, home, about] = all.slice(i * 3, i * 3 + 3);
      assert.equal(drawn.status, 200, JSON.stringify(drawn.json).slice(0, 200));
      assert.match(drawn.json.html, new RegExp(`Only ${w}`));
      for (const other of words.filter((x) => x !== w)) assert.doesNotMatch(drawn.json.html, new RegExp(`Only ${other}`));
      assert.doesNotMatch(home + about, /Only /);
    });
  });

  test('a page whose route does not ask for it says so, and sends no page', async () => {
    const r = await draw('plain', [{ op: 'set', path: 'sections.0.value.tone', value: 'dark' }]);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { used: false });
  });

  test('data that does not fit, and a page that fails to draw, are refused in words; the site goes on', async () => {
    const bad = await draw('home', [{ op: 'set', path: 'sections.0.value.heading', value: 'BREAK THE PAGE' }]);
    assert.equal(bad.status, 422);
    assert.equal(bad.json.error, 'not-drawn');
    assert.match(bad.json.message, /cannot be drawn/);
    const wrong = await draw('home', [{ op: 'set', path: 'sections.0.value.tone', value: 'purple' }]);
    assert.equal(wrong.status, 422);
    const gone = await draw('home', [{ op: 'remove', path: 'sections.9' }]);
    assert.equal(gone.status, 200, 'removing what is not there changes nothing, as a save');
    assert.match(await dev.page('/'), /Welcome/);
  });

  test('a page that fails with a draft does not put an error screen on every open tab', async () => {
    const { WebSocket } = globalThis;
    const token = /const wsToken = "([^"]+)"/.exec(await dev.page('/@vite/client'))?.[1] ?? '';
    const ws = new WebSocket(`${dev.origin.replace('http', 'ws')}/?token=${token}`, 'vite-hmr');
    const seen = [];
    ws.onmessage = (e) => seen.push(JSON.parse(e.data));
    await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = () => j(new Error('no socket')))));
    const bad = await draw('home', [{ op: 'set', path: 'sections.0.value.heading', value: 'BREAK THE PAGE' }]);
    assert.equal(bad.status, 422);
    await new Promise((r) => setTimeout(r, 500));
    ws.close();
    assert.ok(seen.some((m) => m.type === 'connected'), 'the socket listens');
    assert.deepEqual(seen.filter((m) => m.type === 'error'), []);
  });

  test('a page opened from an older file is refused, as a save is', async () => {
    assert.equal((await draw('home', tone, { version: 'old' })).status, 409);
    assert.equal((await draw('nope', tone, { version: 'x' })).status, 404);
    assert.equal((await draw('home', 'x')).status, 400);
  });

  test('another site cannot ask for it', async () => {
    assert.equal((await draw('home', tone, { headers: { origin: 'https://evil.example' } })).status, 403);
  });

  test('the address the server uses is not there in astro dev', async () => {
    const r = await fetch(`${dev.origin}/__markstage/draw`, { method: 'POST', headers: { 'x-markstage-draw-key': '' }, body: '{}' });
    assert.notEqual(r.status, 200);
  });

  test('nothing of any drawing was written', () => {
    assert.equal(site.read(HOME), fs.readFileSync(new URL('./fixtures/draft-site/src/content/pages/home.json', import.meta.url), 'utf8'));
  });
});

describe("the server's preview: the page with unsaved changes, for its key alone", { timeout: 180_000 }, () => {
  const KEY = `k-${sha1(String(Math.random()))}`;
  let site, dev;
  before(async () => {
    site = copySite();
    dev = await startDev(site.dir, { MARKSTAGE_PREVIEW: '1', MARKSTAGE_DRAW_KEY: KEY });
  });
  after(async () => {
    await dev?.stop();
    site?.remove();
  });
  const data = () => {
    const d = JSON.parse(site.read(HOME));
    d.sections[0].value.tone = 'dark';
    return d;
  };
  const ask = (key, body, method = 'POST') =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: dev.port, path: '/__markstage/draw', method, headers: { 'content-type': 'application/json', ...(key === null ? {} : { 'x-markstage-draw-key': key }) } }, (res) => {
        let t = '';
        res.on('data', (c) => (t += c));
        res.on('end', () => resolve({ status: res.statusCode, text: t, cache: res.headers['cache-control'] }));
      });
      req.on('error', reject);
      req.end(method === 'GET' ? undefined : JSON.stringify(body));
    });

  test('with the key: the drawn page; nothing kept for the next request', async () => {
    const r = await ask(KEY, { path: '/', collection: 'pages', id: 'home', data: data() });
    assert.equal(r.status, 200, r.text.slice(0, 200));
    const j = JSON.parse(r.text);
    assert.deepEqual([j.status, j.used, j.problem], [200, true, null]);
    assert.match(j.html, /data-tone="dark"/);
    assert.equal(r.cache, 'no-store');
    assert.match(await dev.page('/'), /data-tone="light"/);
  });

  test('without it, with a wrong one, or as a page: nothing there', async () => {
    const body = { path: '/', collection: 'pages', id: 'home', data: data() };
    for (const [k, m] of [[null, 'POST'], ['', 'POST'], ['wrong', 'POST'], [KEY, 'GET']]) {
      const r = await ask(k, body, m);
      assert.equal(r.status, 404);
      assert.doesNotMatch(r.text, /data-tone/);
    }
  });

  test('a path to another place is refused', async () => {
    for (const path of ['//evil.example/', 'https://evil.example/', '/\\evil.example', '/__open-in-editor?file=no-such-file', '/%5f%5fopen-in-editor', '/@fs/etc/hosts', '/%40fs/etc/hosts', '/a//b/', '/?x=1', '/#x', '/%3fx', '/../x']) assert.equal((await ask(KEY, { path, collection: 'pages', id: 'home', data: data() })).status, 400);
  });
});
