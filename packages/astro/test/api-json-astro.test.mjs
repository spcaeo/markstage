// The dev API's JSON routes with `schema: { astro: true }`: the fields come from the site's own zod schemas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createConverter, readFrontmatter, setFrontmatter } from '@markstage/core';
import { devApi } from '../src/api.mjs';
import { normalizeConfig } from '../src/config.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'markstage-json-astro-')));
const modules = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'node_modules');
const CONFIG = `import { defineCollection, z } from 'astro:content';
const pages = defineCollection({
  schema: z.object({
    title: z.string(),
    tone: z.enum(['light', 'dark']).default('light'),
    sections: z.array(z.discriminatedUnion('discriminant', [
      z.object({ discriminant: z.literal('hero'), value: z.object({ heading: z.string() }) }),
      z.object({ discriminant: z.literal('faq'), value: z.object({ items: z.array(z.object({ q: z.string(), a: z.string() })).default([]) }) }),
    ])),
  }),
});
export const collections = { pages };
`;
let server;
let base;
let origin;
const file = path.join(root, 'src/content/pages/home.json');

before(async () => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{\n  "title": "Home",\n  "sections": [\n    {\n      "discriminant": "hero",\n      "value": {\n        "heading": "Hello"\n      }\n    }\n  ]\n}\n');
  fs.writeFileSync(path.join(root, 'src/content.config.mjs'), CONFIG);
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.symlinkSync(path.join(modules, 'astro'), path.join(root, 'node_modules/astro'));
  const raw = { siteName: 'Test', schema: { astro: true }, collections: [{ id: 'pages', format: 'json', dir: 'src/content/pages' }] };
  fs.writeFileSync(path.join(root, 'markstage.config.mjs'), `export default ${JSON.stringify(raw)};\n`);
  const api = devApi(normalizeConfig(raw, root), async () => ({ md: createConverter(), readFrontmatter, setFrontmatter }), { error() {} });
  server = http.createServer((req, res) => api(req, res, () => ((res.statusCode = 404), res.end())));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  base = `${origin}/markstage/api`;
});
after(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('GET schema: the zod schema as fields (a dropdown, every section kind)', async () => {
  const r = await fetch(`${base}/collections/pages/schema`);
  assert.equal(r.status, 200);
  const { entry } = await r.json();
  assert.deepEqual(entry.fields.tone.options.map((o) => o.value), ['light', 'dark']);
  assert.deepEqual(Object.keys(entry.fields.sections.item.values), ['hero', 'faq']);
});

test('PUT insert: a section the page did not have; a value equal to its zod default is not written', async () => {
  const v = (await (await fetch(`${base}/collections/pages/entries/home`)).json()).version;
  const r = await fetch(`${base}/collections/pages/entries/home`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ version: v, changes: [{ op: 'insert', path: 'sections', index: 1, value: { discriminant: 'faq', value: { items: [] } } }, { op: 'set', path: 'tone', value: 'light' }] }),
  });
  assert.equal(r.status, 200);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(saved.sections[1], { discriminant: 'faq', value: { items: [] } });
  assert.equal('tone' in saved, false, 'a value equal to its default is not written');
});

test('GET schema: the site config’s labels name a choice’s values; a changed config is read again', async () => {
  const cfgFile = path.join(root, 'markstage.config.mjs');
  const was = fs.readFileSync(cfgFile, 'utf8');
  try {
    const raw = { siteName: 'Test', schema: { astro: true, labels: { tone: { dark: 'Dark background' } } }, collections: [{ id: 'pages', format: 'json', dir: 'src/content/pages' }] };
    fs.writeFileSync(cfgFile, `export default ${JSON.stringify(raw)};\n`);
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(cfgFile, later, later);
    const { entry } = await (await fetch(`${base}/collections/pages/schema`)).json();
    assert.deepEqual(entry.fields.tone.options, [
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark background' },
    ]);
  } finally {
    fs.writeFileSync(cfgFile, was);
  }
});
