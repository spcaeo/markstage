// The zod adapter on a content config written the way a real Astro site writes it: imports without ".ts" (resolved
// as Vite resolves them, tsconfig alias included), a recursive menu (z.lazy, a getter), choices with labels, and a
// TypeScript enum.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { fieldAt, JsonEntry } from '../../src/json/index.mjs';
import { describe, loadAstroContent, valueLabel, zodPolicy, zodSchema } from '../../src/json/adapters/zod.mjs';
import { resolveSiteFile } from '../../src/json/adapters/astro-hooks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(here, '..', 'fixtures', 'astro-site-imports');
const CONFIG = path.join(SITE, 'src/content.config.ts');
const band = (entry) => entry.fields.sections.item.values.band.fields;

test('imports resolve as Vite resolves them: no extension, a folder index, ".js" for ".ts", the tsconfig alias', () => {
  const from = pathToFileURL(CONFIG).href;
  const at = (f) => pathToFileURL(path.join(SITE, f)).href;
  assert.equal(resolveSiteFile('./schemas/menu', from), at('src/schemas/menu.ts'));
  assert.equal(resolveSiteFile('./schemas', from), at('src/schemas/index.ts'));
  assert.equal(resolveSiteFile('./schemas/spacing.js', from), at('src/schemas/spacing.ts'));
  assert.equal(resolveSiteFile('@/schemas/tone', from), at('src/schemas/tone.ts'));
  assert.equal(resolveSiteFile('./schemas/nothing', from), null);
  assert.equal(resolveSiteFile('zod', from), null, 'a package is left to Node');
  // a file inside node_modules is a package's: its imports are its own business
  assert.equal(resolveSiteFile('./x', pathToFileURL(path.join(SITE, 'node_modules/p/index.js')).href), null);
});

test('loadAstroContent reads a config whose imports have no ".ts", and a TypeScript enum', async () => {
  const content = await loadAstroContent(CONFIG);
  assert.deepEqual(content.names, ['pages']);
  const f = band(content.described.collections.pages.entry);
  assert.deepEqual(f.tone.options.map((o) => o.value), ['light', 'dark']);
  assert.equal(content.validate('pages', { title: 'Home', sections: [{ discriminant: 'band', value: { heading: 'x', tone: 'dark' } }] }).ok, true);
});

test('the same config is read on a Node that does not strip types by itself (older Node)', () => {
  const script = `import { loadAstroContent } from ${JSON.stringify(path.join(here, '../../src/json/adapters/zod.mjs'))};
const c = await loadAstroContent(${JSON.stringify(CONFIG)});
console.log(c.names.join(), c.described.collections.pages.entry.fields.sections.item.values.band.fields.tone.type);`;
  const out = execFileSync(process.execPath, ['--no-experimental-strip-types', '--no-warnings', '--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(out.trim(), 'pages select');
});

test('a choice shows its value as words: first letter capitalised, dashes as spaces; a union of literals too', async () => {
  const f = band((await loadAstroContent(CONFIG)).described.collections.pages.entry);
  assert.deepEqual(f.spacing.options, [
    { value: 'normal', label: 'Normal' },
    { value: 'extra-wide', label: 'Extra wide' },
  ]);
  assert.deepEqual(f.layout.options, [
    { value: 'grid', label: 'Grid' },
    { value: 'list-view', label: 'List view' },
  ]);
  assert.equal(valueLabel('extra_wide'), 'Extra wide');
  assert.equal(valueLabel('2xl'), '2xl');
});

test('labels from the config name a choice by its field name, wherever the field is; the rest keep the plain words', async () => {
  const content = await loadAstroContent(CONFIG, { labels: { spacing: { normal: 'Normal width' }, tone: { dark: 'Dark background' } } });
  const f = band(content.described.collections.pages.entry);
  assert.deepEqual(f.spacing.options, [
    { value: 'normal', label: 'Normal width' },
    { value: 'extra-wide', label: 'Extra wide' },
  ]);
  assert.deepEqual(f.tone.options.map((o) => o.label), ['Light', 'Dark background']);
  // the section kinds keep their values (the editor names a kind itself)
  assert.deepEqual(content.described.collections.pages.entry.fields.sections.item.discriminant.options, [{ value: 'band', label: 'band' }]);
});

test('a recursive schema (z.lazy, a getter) stops at a depth limit: no crash, no hang, the deep part shown as stored', async () => {
  const entry = (await loadAstroContent(CONFIG)).described.collections.pages.entry;
  const menu = entry.fields.menu;
  assert.equal(menu.type, 'array');
  assert.equal(menu.item.fields.label.type, 'text');
  assert.equal(menu.item.fields.children.item.fields.label.type, 'text', 'a menu inside a menu is still described');
  // somewhere below, the schema is cut: the rest is a field shown as stored, marked recursive
  let at = menu.item;
  let depth = 0;
  while (at.type === 'object') {
    at = at.fields.children.item;
    depth++;
  }
  assert.ok(depth >= 2 && depth <= 6, `cut after ${depth} levels`);
  assert.deepEqual([at.type, at.recursive], ['custom', true]);
  assert.equal(entry.fields.tree.fields.children.item.fields.label.type, 'text');
  assert.equal(JSON.stringify(entry).length < 200_000, true);
});

test('a recursive schema that branches does not blow up, and a lazy that only points at itself is shown as stored', () => {
  const wide = z.lazy(() => z.object({ a: z.array(wide), b: z.array(wide), c: z.array(wide), d: wide.optional(), e: z.record(z.string(), wide) }));
  const started = Date.now();
  const out = zodSchema({ things: { schema: z.object({ root: wide }) } });
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  assert.ok(JSON.stringify(out).length < 2_000_000);
  const self = z.lazy(() => self);
  assert.equal(describe(self, 'p').type, 'custom');
  // the real zod still checks deep data, the editor's schema is only cut
  const tree = z.object({ label: z.string(), get kids() { return z.array(tree); } });
  let deep = { label: 'x', kids: [] };
  for (let i = 0; i < 30; i++) deep = { label: String(i), kids: [deep] };
  assert.equal(tree.safeParse(deep).success, true);
  assert.equal(describe(tree, 'p').type, 'object');
});

test('an optional checkbox with no default has none, and a save still leaves out its false', async () => {
  const content = await loadAstroContent(CONFIG);
  const entry = content.described.collections.pages.entry;
  const f = band(entry);
  assert.deepEqual([f.hidden.type, f.hidden.optional, f.hidden.default], ['checkbox', true, undefined]);
  assert.deepEqual([f.wide.type, f.wide.optional, f.wide.default], ['checkbox', true, false]);
  assert.equal(zodPolicy.omit(false, f.hidden), true);
  assert.equal(zodPolicy.omit(true, f.hidden), false);
  const doc = JsonEntry.parse('{\n  "title": "Home",\n  "sections": [{ "discriminant": "band", "value": { "heading": "x" } }]\n}\n', { schema: entry, policy: zodPolicy });
  doc.set('sections.0.value.hidden', false);
  assert.equal('hidden' in doc.value.sections[0].value, false);
  assert.equal(fieldAt(entry, 'sections.0.value.hidden', doc.value).type, 'checkbox');
});
