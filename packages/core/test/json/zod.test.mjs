import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { JsonEntry, defaultValue, fieldAt, bindingKind } from '../../src/json/index.mjs';
import { describe, findAstroConfig, loadAstroContent, zodPolicy, zodSchema } from '../../src/json/adapters/zod.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(here, '..', 'fixtures', 'astro-site');

const content = await loadAstroContent(path.join(SITE, 'src/content.config.ts'));
const pages = content.described.collections.pages.entry;

test('findAstroConfig: the content config of an Astro site, else null', () => {
  assert.equal(findAstroConfig(SITE), path.join(SITE, 'src/content.config.ts'));
  assert.equal(findAstroConfig(path.join(SITE, 'src')), null);
});

test('loadAstroContent reads a TypeScript content config that imports astro:content, and names its collections', () => {
  assert.deepEqual(content.names, ['pages', 'authors']);
  assert.equal(content.described.source, 'astro');
  assert.deepEqual(content.described.collections.pages.format, { data: 'json' });
});

test('an enum is a dropdown, with its default and the fact that it may be missing', () => {
  const tone = fieldAt(pages, 'sections.0.value.tone', { sections: [{ discriminant: 'hero', value: {} }] });
  assert.equal(tone.type, 'select');
  assert.deepEqual(tone.options.map((o) => o.value), ['light', 'dark']);
  assert.equal(tone.default, 'light');
  assert.equal(tone.optional, true);
});

test('a union of literals is a dropdown too', () => {
  const size = fieldAt(pages, 'sections.0.value.size', { sections: [{ discriminant: 'hero', value: {} }] });
  assert.deepEqual(size.options.map((o) => o.value), ['s', 'm', 'l']);
  assert.equal(size.default, 'm');
});

test('a discriminated union is the list of section kinds, stored as { discriminant, value }', () => {
  const sections = pages.fields.sections;
  assert.equal(sections.type, 'array');
  assert.equal(sections.item.type, 'conditional');
  assert.deepEqual(Object.keys(sections.item.values), ['hero', 'faq', 'prose']);
  assert.deepEqual(sections.item.storage, { discriminant: 'discriminant', value: 'value' });
  assert.deepEqual(sections.item.discriminant.options.map((o) => o.value), ['hero', 'faq', 'prose']);
});

test('strings: url, date, long text and described text; numbers: integer; booleans: checkbox with its default', () => {
  assert.equal(pages.fields.published.type, 'date');
  assert.equal(pages.fields.canonical.type, 'url');
  const hero = pages.fields.sections.item.values.hero.fields;
  assert.equal(hero.lead.multiline, true);
  assert.equal(hero.heading.description, 'The big line at the top');
  assert.deepEqual([hero.columns.type, hero.columns.integer, hero.columns.default], ['number', true, 2]);
  assert.equal(hero.button.fields.external.type, 'checkbox');
  assert.equal(hero.button.fields.external.default, false);
});

test('objects with src + alt are images, with href + text links; image() and reference() are an image and a relationship', () => {
  assert.equal(pages.fields.og.role, 'image');
  assert.equal(bindingKind(pages.fields.og), 'image');
  assert.equal(pages.fields.sections.item.values.hero.fields.button.role, 'link');
  assert.equal(pages.fields.cover.type, 'image');
  assert.deepEqual([pages.fields.author.type, pages.fields.author.collection], ['relationship', 'authors']);
  assert.deepEqual([pages.fields.related.type, pages.fields.related.multiple, pages.fields.related.collection], ['relationship', true, 'pages']);
});

test('what has no form (a record) is shown as it is', () => {
  assert.equal(pages.fields.tags.type, 'custom');
});

test('required fields say so, optional ones say so', () => {
  assert.equal(pages.fields.title.required, true);
  assert.equal(pages.fields.title.optional, undefined);
  assert.equal(pages.fields.published.optional, true);
  assert.equal(pages.fields.published.required, undefined);
});

test('a new section has every key, with the defaults zod knows; optional empties are not written', () => {
  const item = pages.fields.sections.item;
  assert.deepEqual(defaultValue(item, 'hero'), {
    discriminant: 'hero',
    value: { heading: '', lead: '', tone: 'light', size: 'm', columns: 2, button: { text: '', href: '', external: false } },
  });
  const entry = JsonEntry.parse('{\n  "title": "Home",\n  "sections": []\n}\n', { schema: pages, policy: zodPolicy });
  entry.insert('sections', 0, defaultValue(item, 'hero'));
  assert.deepEqual(entry.value.sections[0], { discriminant: 'hero', value: { heading: '', button: { text: '', href: '' } } });
  assert.deepEqual(content.validate('pages', { title: 'Home', sections: [{ discriminant: 'faq', value: {} }] }), { ok: true, issues: [] });
});

test('the policy leaves out an optional field holding nothing or its default, keeps a required one and any list', () => {
  const opt = { type: 'text', optional: true };
  assert.equal(zodPolicy.omit('', opt), true);
  assert.equal(zodPolicy.omit(null, opt), true);
  assert.equal(zodPolicy.omit('x', opt), false);
  assert.equal(zodPolicy.omit('light', { type: 'select', optional: true, default: 'light', options: [] }), true);
  assert.equal(zodPolicy.omit('dark', { type: 'select', optional: true, default: 'light', options: [] }), false);
  assert.equal(zodPolicy.omit('', { type: 'text', required: true }), false);
  assert.equal(zodPolicy.omit([], { type: 'array', optional: true, default: [], item: opt }), false);
});

test('validate runs the real zod schema on one entry and names the paths', () => {
  const bad = content.validate('pages', { title: 5, sections: [{ discriminant: 'hero', value: { heading: 'x', tone: 'green' } }, { discriminant: 'nope', value: {} }] });
  assert.equal(bad.ok, false);
  const paths = bad.issues.map((i) => i.path);
  assert.ok(paths.includes('title'));
  assert.ok(paths.includes('sections.0.value.tone'), paths.join());
  assert.ok(paths.some((p) => p.startsWith('sections.1')));
  assert.equal(content.validate('pages', { title: 'ok', sections: [] }).ok, true);
  assert.equal(content.validate('missing', {}).ok, true);
});

test('the same file is read when Node does not strip types by itself (older Node)', () => {
  const script = `import { loadAstroContent } from ${JSON.stringify(path.join(here, '../../src/json/adapters/zod.mjs'))};
const c = await loadAstroContent(${JSON.stringify(path.join(SITE, 'src/content.config.ts'))});
console.log(c.names.join());`;
  const out = execFileSync(process.execPath, ['--no-experimental-strip-types', '--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(out.trim(), 'pages,authors');
});

test('a config that is not a content config says what is missing', async () => {
  await assert.rejects(loadAstroContent(path.join(SITE, 'no-collections.mjs')), /does not export `collections`/);
});

// ---- zod 3 --------------------------------------------------------------------------------------------------------

// objects shaped like zod 3's (checked against zod 3.2x): `_def.typeName`, `_def.shape()`, `_def.defaultValue()`
const z3 = {
  string: (checks = []) => ({ _def: { typeName: 'ZodString', checks } }),
  number: (checks = []) => ({ _def: { typeName: 'ZodNumber', checks } }),
  boolean: () => ({ _def: { typeName: 'ZodBoolean' } }),
  literal: (value) => ({ _def: { typeName: 'ZodLiteral', value } }),
  enum: (values) => ({ _def: { typeName: 'ZodEnum', values } }),
  optional: (innerType) => ({ _def: { typeName: 'ZodOptional', innerType } }),
  default: (innerType, v) => ({ _def: { typeName: 'ZodDefault', innerType, defaultValue: () => v } }),
  effects: (schema) => ({ _def: { typeName: 'ZodEffects', schema } }),
  object: (shape) => ({ _def: { typeName: 'ZodObject', shape: () => shape } }),
  array: (type) => ({ _def: { typeName: 'ZodArray', type } }),
  du: (discriminator, options) => ({ _def: { typeName: 'ZodDiscriminatedUnion', discriminator, options } }),
  described: (s, description) => ({ ...s, _def: { ...s._def, description } }),
};

test('zod 3 schemas are read the same way', () => {
  const schema = z3.object({
    title: z3.effects(z3.string()),
    site: z3.string([{ kind: 'url' }]),
    count: z3.number([{ kind: 'int' }]),
    tone: z3.default(z3.enum(['light', 'dark']), 'dark'),
    note: z3.optional(z3.described(z3.string(), 'Shown under the title')),
    sections: z3.array(z3.du('discriminant', [z3.object({ discriminant: z3.literal('hero'), value: z3.object({ heading: z3.string() }) }), z3.object({ discriminant: z3.literal('cta'), value: z3.object({ label: z3.string() }) })])),
  });
  const out = zodSchema({ pages: { schema } });
  const f = out.collections.pages.entry.fields;
  assert.equal(f.title.type, 'text');
  assert.equal(f.site.type, 'url');
  assert.deepEqual([f.count.type, f.count.integer], ['number', true]);
  assert.deepEqual([f.tone.type, f.tone.default, f.tone.optional], ['select', 'dark', true]);
  assert.deepEqual([f.note.type, f.note.optional, f.note.description], ['text', true, 'Shown under the title']);
  assert.deepEqual(Object.keys(f.sections.item.values), ['hero', 'cta']);
});

// ---- other shapes -------------------------------------------------------------------------------------------------

test('a flat union (options that are not { tag, value }) stays read-only; a union of numbers too', () => {
  const flat = z.discriminatedUnion('type', [z.object({ type: z.literal('a'), x: z.string(), y: z.string() }), z.object({ type: z.literal('b'), z: z.string() })]);
  assert.equal(describe(flat, 'p').type, 'custom');
  assert.equal(describe(z.union([z.literal(1), z.literal(2)]), 'p').type, 'custom');
});

test('nullable and wrapped schemas are unwrapped; text options can mark rich and long text', () => {
  const f = describe(z.string().nullable().optional(), 'pages.body', { rich: (s, p) => p.endsWith('body'), multiline: () => false });
  assert.deepEqual([f.type, f.rich, f.multiline, f.nullable, f.optional], ['text', true, true, true, true]);
  assert.equal(describe(z.string().refine((s) => s.length > 0).transform((s) => s.trim()), 'p').type, 'text');
  assert.equal(describe(z.preprocess((v) => v, z.number()), 'p').type, 'number');
});

test('a collection with no zod schema (or a non-object) is left out; a function schema gets image()', () => {
  const image = () => z.string().describe('markstage:image');
  const out = zodSchema({ a: { loader: {} }, b: { schema: z.string() }, c: { schema: ({ image: i }) => z.object({ pic: i() }) } }, {}, { image });
  assert.deepEqual(Object.keys(out.collections), ['c']);
  assert.equal(out.collections.c.entry.fields.pic.type, 'image');
});
