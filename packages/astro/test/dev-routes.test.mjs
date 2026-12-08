// The class guard for "the editor calls a route the dev API does not have" (a 404 in the console of `astro dev`): every API
// path the editor's source calls is found, and each must be in the list of core's dev-routes.mjs, as a route the dev API
// answers (sent to a real dev API here), one it hands to a server (api-forward.mjs), or one that is marked server-only
// (the editor does not send it in dev, packages/editor/src/api.ts). A new call in the editor that is in none of them fails.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createConverter, readFrontmatter, setFrontmatter } from '@markstage/core';
import { ROUTES, isServerOnly, routeFor } from '@markstage/core/dev-routes';
import { devApi } from '../src/api.mjs';
import { forwarded } from '../src/api-forward.mjs';
import { normalizeConfig } from '../src/config.mjs';

const EDITOR_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../editor/src');

/** The template literal or string that starts at `at` (a quote or backtick): [text, end], `${…}` kept whole. */
function literalAt(src, at) {
  const q = src[at];
  let i = at + 1;
  let out = '';
  while (i < src.length && src[i] !== q) {
    if (src[i] === '\\') {
      out += src[i + 1];
      i += 2;
    } else if (q === '`' && src[i] === '$' && src[i + 1] === '{') {
      let depth = 0;
      let j = i + 1;
      for (; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}' && --depth === 0) break;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
    } else out += src[i++];
  }
  return out;
}

/** `${…}` made `:x`; a query string put on by a helper (`entries${qs(f)}`) dropped; a helper that builds the path expanded. */
function normalize(text, helpers) {
  let t = text;
  for (let n = 0; n < 4; n++) {
    t = t.replace(/\$\{(\w+)\([^}]*\)\}/g, (all, name) => (helpers.has(name) ? helpers.get(name) : all));
  }
  let out = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '$' && t[i + 1] === '{') {
      let depth = 0;
      let j = i + 1;
      for (; j < t.length; j++) {
        if (t[j] === '{') depth++;
        else if (t[j] === '}' && --depth === 0) break;
      }
      out += ':x';
      i = j;
    } else out += t[i];
  }
  const [p, q] = out.split('?');
  const clean = p.replace(/([a-z-])(:x)$/, '$1').replace(/\/:x$/, '/:x');
  return q === undefined ? clean : `${clean}?${q}`;
}

/** Every API path the editor's source passes to request(), call(), apiPath() or api(): {path, files}. */
function editorCalls() {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.ts')) files.push(p);
    }
  };
  walk(EDITOR_SRC);
  const found = new Map();
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    // `const entry = (c: string, id: string) => \`collections/…\``: a helper that builds a path
    const helpers = new Map();
    for (const m of src.matchAll(/const (\w+) = \([^)]*\)(?:: string)? =>\s*`/g)) helpers.set(m[1], literalAt(src, m.index + m[0].length - 1));
    const expanded = new Map([...helpers].map(([k, v]) => [k, v]));
    for (const m of src.matchAll(/\b(?:request|call|apiPath|api)\s*(?:<[^()]*?>)?\s*\(\s*(?=[`'"])/g)) {
      const at = m.index + m[0].length;
      const raw = literalAt(src, at);
      const p = normalize(raw, expanded);
      if (!p || p.startsWith(':x') || /^[A-Z]/.test(p)) continue; // not an API path (a helper's own argument), or built by code we cannot read
      const rel = path.relative(EDITOR_SRC, file);
      (found.get(p) ?? found.set(p, new Set()).get(p)).add(rel);
    }
  }
  return [...found].map(([p, f]) => ({ path: p, files: [...f] })).sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** A path with real ids: a collection that exists, an entry that exists, or a plain id. */
function concrete(p) {
  const [pp, q] = p.split('?');
  const segs = pp.split('/').map((s, i, all) => (s === ':x' || s.startsWith(':') ? (all[i - 1] === 'collections' ? 'posts' : all[i - 1] === 'entries' ? 'hello' : s === ':slug' ? 'nobody' : 'x') : s === '*' ? 'x' : s));
  return segs.join('/') + (q ? `?${q.replace(/:x/g, 'x')}` : '');
}

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ms-dev-routes-')));
let server;
let origin;
before(async () => {
  fs.mkdirSync(path.join(root, 'src/content/posts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/content/posts/hello.md'), '---\ntitle: Hello\n---\n\nHi.\n');
  const cfg = normalizeConfig({ collections: [{ id: 'posts', format: 'md', dir: 'src/content/posts', url: '/posts/{id}/' }] }, root);
  const api = devApi(cfg, async () => ({ md: createConverter(), readFrontmatter, setFrontmatter }), { error() {} }, { forward: undefined });
  server = http.createServer((req, res) => api(req, res, () => ((res.statusCode = 404), res.end('{}'))));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

/** What the dev API says to a request: {status, message}; `missing` when it has no such route at all. */
async function ask(method, p) {
  const r = await fetch(`${origin}/markstage/api/${p}`, { method, headers: { Origin: origin, 'Content-Type': 'application/json' }, ...(method === 'GET' ? {} : { body: '{}' }) });
  const body = await r.json().catch(() => ({}));
  const message = String(body?.message ?? '');
  return { status: r.status, message, missing: r.status === 404 && /no such route|Unknown route/i.test(message) };
}

test('the scan finds the editor’s calls (so the guard below is not empty)', () => {
  const calls = editorCalls();
  const paths = calls.map((c) => c.path);
  assert.ok(calls.length > 150, `found ${calls.length} calls`);
  for (const p of ['index', 'ai', 'collections/:x/schema', 'collections/:x/entries/:x/duplicate', 'auth/me', 'site/health', 'releases', 'users?brief=1', 'collections/:x/entries/:x/publish', 'releases/:x/approve', 'design/files/:x/revisions']) assert.ok(paths.includes(p), `${p} is called`);
  assert.deepEqual(paths.filter((p) => p.includes('$') || p.includes('`') || p.includes('{')), [], 'every template is resolved');
});

test('every API path the editor calls is in the list of dev routes: answered in dev, handed to a server, or marked server-only', () => {
  const unlisted = editorCalls().filter((c) => !routeFor(c.path));
  assert.deepEqual(
    unlisted.map((c) => `${c.path}  (${c.files.join(', ')})`),
    [],
    'the editor calls a route that packages/core/src/dev-routes.mjs does not list: add it as `dev` (and build it in packages/astro/src/api*.mjs) or as `server`',
  );
});

test('a route listed as dev is answered by the dev API (a request is sent to each: never "no such route")', async () => {
  const dev = ROUTES.filter((r) => r.kind === 'dev');
  assert.ok(dev.length > 15);
  const bad = [];
  for (const r of dev) {
    for (const method of r.methods ?? ['GET']) {
      const p = concrete(r.route);
      const a = await ask(method, p);
      if (a.missing) bad.push(`${method} ${p}: ${a.message}`);
    }
  }
  assert.deepEqual(bad, []);
  // the two the console showed as 404 in dev
  const ai = await (await fetch(`${origin}/markstage/api/ai`)).json();
  assert.deepEqual([ai.on, ai.reason, ai.kinds], [false, 'dev', []]);
  assert.match(ai.why, /Markstage server/);
  const schema = await fetch(`${origin}/markstage/api/collections/posts/schema`);
  assert.deepEqual([schema.status, await schema.json()], [200, { entry: null }]);
});

test('a route listed as server-only is one the dev API does not have (so the list stays honest: build it, then move it)', async () => {
  const bad = [];
  for (const c of editorCalls()) {
    if (routeFor(c.path)?.kind !== 'server') continue;
    const p = concrete(c.path);
    const a = await ask('GET', p);
    if (a.status !== 404) bad.push(`GET ${p} answered ${a.status}`);
  }
  assert.deepEqual(bad, [], 'the dev API now answers these: list them as `dev` in dev-routes.mjs');
});

test('what the dev API hands to a server is what the list says: links, topics and the undo', () => {
  const calls = editorCalls();
  const wrong = calls.filter((c) => {
    const parts = c.path.split('?')[0].split('/').filter(Boolean);
    return forwarded(parts) !== (routeFor(c.path)?.kind === 'forward');
  });
  assert.deepEqual(wrong.map((c) => c.path), []);
  assert.ok(calls.some((c) => routeFor(c.path)?.kind === 'forward'));
});

test('server-only paths are named for the editor’s guard; the dev ones and the forwarded ones are not', () => {
  for (const p of ['ai/suggest', 'site/health', 'auth/login', 'users', 'users/u_1', 'media/index', 'media/m_1/replace', 'collections/posts/entries/hello/duplicate', 'preview/gallery', 'preview/posts/hello/shell', 'env/plans', 'library?perPage=200']) assert.equal(isServerOnly(p), true, p);
  for (const p of ['ai', 'auth/me', 'index', 'collections', 'collections/posts/schema', 'collections/posts/entries?perPage=200', 'collections/posts/entries/hello', 'media', 'media/m_1', 'media/m_1/file', 'users?brief=1', 'stock', 'preview/posts/hello', 'authors/jo', 'links/map', 'topics/t_1', 'site/undo']) assert.equal(isServerOnly(p), false, p);
});
