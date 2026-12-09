// Astro adapter: builds a Markstage schema descriptor (../schema.mjs) from the zod schemas of a site's own
// content config (src/content.config.ts), and the save policy that keeps what the editor writes valid for them.
//
//   const content = await loadAstroContent('<site>/src/content.config.ts');   (imports the config, see below)
//   content.described.collections.pages.entry     the pages collection's fields
//   content.validate('pages', data)               { ok, issues: [{ path, message }] } from the real zod schema
//
// What each zod type becomes:
//   z.string()               text          .url() / z.url() -> url     z.iso.date() / z.date() -> date   (datetime too)
//   z.number() / .int()      number        z.boolean()      -> checkbox
//   z.enum([...]) / union of literals / nativeEnum  -> select (a dropdown); each value's label is the site's
//                            (options.labels: { fieldName: { value: 'Label' } }), else the value as words ("Extra wide")
//   z.object({...})          object        with src + alt -> an image, with href + text -> a link (same roles as Keystatic)
//   z.array(x)               array         z.array(reference('x')) -> a relationship list
//   z.discriminatedUnion('discriminant', [z.object({ discriminant: z.literal('hero'), value: heroSchema }), ...])
//                            conditional   every option is a section kind ("Add section" offers them all)
//   image() (Astro's helper) -> image      reference('x') -> relationship
//   .optional() .nullable() .default(x)    -> `optional`, `nullable` and `default` on the field (a new item gets the default)
//   .describe('...')         -> the field's description
//   anything else (record, tuple, a union that is not literals, a flat union ...)  -> custom: shown as it is, read-only
//   a recursive schema (z.lazy, a getter: a menu that holds menus) is described a few levels deep; below that it is
//                            `{ type: 'custom', recursive: true }` (the editor reads that part's kinds from the data)
//
// Zod 3 and zod 4 are both read (their internals differ: `_def.typeName` against `_zod.def.type`).
//
// Astro's content config imports `astro:content`, a module only Astro's own build knows. loadAstroContent() registers
// a small loader hook (astro-hooks.mjs) that answers it with a stand-in (defineCollection, reference, image and `z` from
// the site's own zod), so the config can be read by plain Node, the same way the Keystatic adapter reads its config.

import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { ROLES, roleOfKeys, SCHEMA_VERSION } from '../schema.mjs';

/**
 * @typedef {object} ZodOptions
 * @property {(schema: any, path: string) => boolean} [rich]       text whose value is HTML
 * @property {(schema: any, path: string) => boolean} [multiline]  text edited in a text area
 * @property {(schema: any, path: string) => string | undefined} [collections]  a relationship's collection
 * @property {Record<string, string[]>} [roles]  extra object roles: { role: [keys] }
 * @property {Record<string, Record<string, string>>} [labels]  a choice's labels by field name: { spacing: { normal: 'Normal' } }
 */

/** Where Astro looks for the content config. */
export const ASTRO_CONFIG_FILES = ['src/content.config.ts', 'src/content.config.mts', 'src/content.config.js', 'src/content.config.mjs', 'src/content/config.ts', 'src/content/config.mts', 'src/content/config.js', 'src/content/config.mjs'];

/** The site's Astro content config file, or null. */
export function findAstroConfig(root) {
  const hit = ASTRO_CONFIG_FILES.map((f) => path.join(root, f)).find((f) => fs.existsSync(f));
  return hit ?? null;
}

// ---- reading zod, either version -----------------------------------------------------------------------------------

const defOf = (s) => s?._zod?.def ?? s?._def;
const call = (v) => {
  try {
    return typeof v === 'function' ? v() : v;
  } catch {
    return undefined;
  }
};
const MARK = 'markstage:';

/** The type of a zod schema as one lower-case word, the same for both versions ("string", "discriminatedunion"). */
function kindOf(s) {
  const d = defOf(s);
  if (!d) return 'unknown';
  if (typeof d.typeName === 'string') return d.typeName.replace(/^Zod/, '').toLowerCase();
  if (d.type === 'union' && d.discriminator) return 'discriminatedunion';
  return String(d.type);
}

/** Wrappers that change nothing about the stored shape; the value is the schema inside. */
function inner(s, kind) {
  const d = defOf(s);
  switch (kind) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'nonoptional':
    case 'catch':
    case 'readonly':
      return d.innerType;
    case 'branded':
      return d.type;
    case 'promise':
      return d.innerType ?? d.type;
    case 'lazy':
      return call(d.getter);
    case 'effects': // zod 3: refine, transform, preprocess
      return d.schema;
    case 'pipe': // zod 4: transform = pipe(schema, transform); preprocess = pipe(transform, schema)
      return kindOf(d.in) === 'transform' ? d.out : d.in;
    case 'pipeline': // zod 3
      return kindOf(d.in) === 'transform' ? d.out : d.in;
    default:
      return undefined;
  }
}

const WRAPPERS = new Set(['optional', 'nullable', 'default', 'prefault', 'nonoptional', 'catch', 'readonly', 'branded', 'promise', 'lazy', 'effects', 'pipe', 'pipeline']);

/** Peels wrappers off `schema`: the schema inside and what the wrappers said about it. */
function peel(schema) {
  const out = { schema, optional: false, nullable: false, default: undefined, descriptions: [], layers: [] };
  for (let i = 0; i < 20; i++) {
    out.layers.push(out.schema);
    const kind = kindOf(out.schema);
    const text = descriptionOf(out.schema);
    if (text) out.descriptions.push(text);
    if (!WRAPPERS.has(kind)) return { ...out, kind };
    if (kind === 'optional') out.optional = true;
    if (kind === 'nullable') out.nullable = true;
    if ((kind === 'default' || kind === 'prefault') && out.default === undefined) {
      out.optional = true;
      out.default = call(defOf(out.schema).defaultValue);
    }
    if (kind === 'catch') out.optional = true;
    const next = inner(out.schema, kind);
    if (!next) return { ...out, kind: 'unknown' };
    out.schema = next;
  }
  return { ...out, kind: 'unknown' };
}

function descriptionOf(s) {
  const t = s?.description ?? defOf(s)?.description;
  return typeof t === 'string' && t ? t : undefined;
}

const checksOf = (s) => (defOf(s)?.checks ?? []).map((c) => c?._zod?.def ?? c);

/** What a string is meant to hold: 'url', 'date', 'datetime', or undefined. */
function stringFormat(s) {
  const d = defOf(s);
  const bag = s?._zod?.bag ?? {};
  const f = d.format ?? bag.format;
  if (f === 'url') return 'url';
  if (f === 'date') return 'date';
  if (f === 'datetime') return 'datetime';
  for (const c of checksOf(s)) {
    if (c.kind === 'url') return 'url';
    if (c.kind === 'datetime') return 'datetime';
    if (c.kind === 'date') return 'date';
    if (c.check === 'string_format') {
      if (c.format === 'url') return 'url';
      if (c.format === 'date') return 'date';
      if (c.format === 'datetime') return 'datetime';
    }
  }
  return undefined;
}

function maxLength(s) {
  const d = defOf(s);
  const bag = s?._zod?.bag ?? {};
  const fromChecks = checksOf(s).map((c) => (c.kind === 'max' ? c.value : c.check === 'max_length' ? c.maximum : undefined)).filter((n) => typeof n === 'number');
  return Math.max(0, ...[bag.maximum, d.maximum, ...fromChecks].filter((n) => typeof n === 'number'));
}

const isInteger = (s) => {
  const d = defOf(s);
  const bag = s?._zod?.bag ?? {};
  return /int/.test(String(d.format ?? bag.format ?? '')) || checksOf(s).some((c) => c.kind === 'int' || c.format === 'safeint' || c.format === 'int32' || c.format === 'uint32');
};

/** The values of a zod enum, in order (zod 4 keeps them as entries, zod 3 as a list or an object). */
function enumValues(s, kind) {
  const d = defOf(s);
  if (kind === 'enum') {
    if (d.entries) return Object.values(d.entries).filter((v, i, all) => all.indexOf(v) === i && typeof v !== 'undefined');
    return [...(d.values ?? [])];
  }
  // nativeenum: a TypeScript enum object lists its numeric members both ways; keep the names' values
  const obj = d.values ?? d.entries ?? {};
  return Object.entries(obj)
    .filter(([k]) => !(typeof obj[obj[k]] === 'number' && String(obj[obj[k]]) === k))
    .map(([, v]) => v);
}

const literalsOf = (s) => {
  const d = defOf(s);
  if (Array.isArray(d.values)) return [...d.values];
  return 'value' in d ? [d.value] : [];
};

/** The options of a union of only literals (and null), as values; undefined for any other union. */
function literalUnion(s) {
  const out = [];
  for (const o of defOf(s).options ?? []) {
    const p = peel(o);
    if (p.kind === 'literal') out.push(...literalsOf(p.schema));
    else if (p.kind === 'enum') out.push(...enumValues(p.schema, 'enum'));
    else return undefined;
  }
  return out;
}

function shapeOf(s) {
  const d = defOf(s);
  return typeof d.shape === 'function' ? d.shape() : d.shape ?? {};
}

// ---- schema -> field ----------------------------------------------------------------------------------------------

// A recursive schema (a menu of menus) is described this many levels deep: one schema may hold itself MAX_REPEAT
// times on one path; past that, past MAX_DEPTH nested fields, or past MAX_FIELDS fields in all (a schema that
// branches into itself), the rest is "shown as stored". zod itself still checks the whole value (validate).
const MAX_REPEAT = 2;
const MAX_DEPTH = 32;
const MAX_FIELDS = 20_000;
const CUT = Object.freeze({ type: 'custom', recursive: true });

/**
 * One zod schema as a Markstage field. `path` is dotted, with "*" for array items ("pages.sections.*.value.heading").
 * @param {any} schema
 * @param {string} path
 * @param {ZodOptions} [options]
 * @param {Record<string, string[]>} [roles]
 * @param {{ on: Map<any, number>, depth: number, fields: { n: number } }} [walk] where the description is (internal)
 */
export function describe(schema, path, options = {}, roles = ROLES, walk = { on: new Map(), depth: 0, fields: { n: 0 } }) {
  const p = peel(schema);
  if (walk.depth >= MAX_DEPTH || ++walk.fields.n > MAX_FIELDS || p.layers.some((s) => (walk.on.get(s) ?? 0) >= MAX_REPEAT)) return { ...CUT, ...(p.optional ? { optional: true } : { required: true }) };
  for (const s of p.layers) walk.on.set(s, (walk.on.get(s) ?? 0) + 1);
  walk.depth++;
  try {
    return described(p, path, options, roles, walk);
  } finally {
    walk.depth--;
    for (const s of p.layers) walk.on.set(s, walk.on.get(s) - 1);
  }
}

function described(p, path, options, roles, walk) {
  const marks = p.descriptions.filter((t) => t.startsWith(MARK));
  const description = p.descriptions.find((t) => !t.startsWith(MARK));
  const field = body(p, path, options, roles, marks, walk);
  const extra = {};
  if (p.optional) extra.optional = true;
  else extra.required = true;
  if (p.nullable) extra.nullable = true;
  if (description) extra.description = description;
  const dflt = p.default !== undefined ? jsonable(p.default) : undefined;
  if (dflt !== undefined) extra.default = dflt;
  // a checkbox zod may leave out starts unticked, with no default of its own (the policy leaves its false out)
  else if (field.type === 'checkbox' && p.optional) delete field.default;
  return clean({ ...field, ...extra });
}

function body(p, path, options, roles, marks, walk) {
  const s = p.schema;
  const ref = marks.find((t) => t.startsWith(`${MARK}reference:`));
  if (ref) return { type: 'relationship', collection: ref.slice(`${MARK}reference:`.length) || undefined };
  if (marks.includes(`${MARK}image`)) return { type: 'image' };
  switch (p.kind) {
    case 'string': {
      const format = stringFormat(s);
      if (format) return { type: format };
      const rich = options.rich?.(s, path) || undefined;
      const multiline = options.multiline?.(s, path) || rich || maxLength(s) >= 200 || undefined;
      return clean({ type: 'text', multiline, rich });
    }
    case 'date':
      return { type: 'date' };
    case 'number':
    case 'bigint':
      return clean({ type: 'number', integer: isInteger(s) || p.kind === 'bigint' || undefined });
    case 'boolean':
      return { type: 'checkbox', default: false };
    case 'enum':
    case 'nativeenum':
      return select(enumValues(s, p.kind), labelsFor(path, options));
    case 'literal':
      return select(literalsOf(s), labelsFor(path, options));
    case 'union': {
      const values = literalUnion(s);
      return values?.length ? select(values.filter((v) => v !== null), labelsFor(path, options)) : custom(p);
    }
    case 'discriminatedunion':
      return conditional(s, path, options, roles, walk) ?? custom(p);
    case 'object': {
      const fields = {};
      for (const [key, f] of Object.entries(shapeOf(s))) fields[key] = describe(f, `${path}.${key}`, options, roles, walk);
      const role = roleOfKeys(Object.keys(fields), roles);
      return clean({ type: 'object', role, fields });
    }
    case 'array': {
      const element = defOf(s).element ?? defOf(s).type;
      const item = describe(element, `${path}.*`, options, roles, walk);
      if (item.type === 'relationship') return clean({ type: 'relationship', multiple: true, collection: item.collection });
      return { type: 'array', item };
    }
    default:
      return custom(p);
  }
}

/** A value as words, for a choice with no label of its own: "extra-wide" is "Extra wide". */
export function valueLabel(value) {
  const words = String(value).replace(/[-_]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : String(value);
}

/** The site's labels for the choice at `path` (options.labels, by the field's name: its last key that is not "*"). */
function labelsFor(path, options) {
  const name = String(path).split('.').filter((k) => k !== '*').at(-1);
  const own = name !== undefined && Object.hasOwn(options.labels ?? {}, name) ? options.labels[name] : undefined;
  return own && typeof own === 'object' ? own : {};
}

// a dropdown holds text; a choice of numbers or other values is shown as it is. `labels`: value -> label; a value
// without one is shown as words. `labels === null` keeps the values themselves (the section kinds: the editor names those)
const select = (values, labels = {}) =>
  values.length && values.every((v) => typeof v === 'string')
    ? { type: 'select', options: values.map((v) => ({ label: labels === null ? v : typeof labels[v] === 'string' && labels[v] ? labels[v] : valueLabel(v), value: v })) }
    : { type: 'custom' };
const custom = () => ({ type: 'custom' });

/**
 * A discriminated union whose options are `{ <discriminator>: literal, <key>: schema }` (the same one key in each):
 * the section shape, stored as `{ discriminant, value }`. Any other union (flat options) is not a section list.
 */
function conditional(s, path, options, roles, walk) {
  const d = defOf(s);
  const discriminator = d.discriminator;
  const members = d.options ?? [];
  const values = {};
  const kinds = [];
  let valueKey;
  for (const m of members) {
    const mp = peel(m);
    if (mp.kind !== 'object') return undefined;
    const shape = shapeOf(mp.schema);
    const tag = shape[discriminator] && literalsOf(peel(shape[discriminator]).schema);
    const rest = Object.keys(shape).filter((k) => k !== discriminator);
    if (!tag?.length || rest.length !== 1 || (valueKey && rest[0] !== valueKey)) return undefined;
    valueKey = rest[0];
    for (const t of tag) {
      kinds.push(t);
      values[t] = describe(shape[valueKey], `${path}.${valueKey}`, options, roles, walk);
    }
  }
  if (!kinds.length) return undefined;
  return { type: 'conditional', discriminant: select(kinds, null), values, storage: { discriminant: discriminator, value: valueKey } };
}

/** A default zod gave, if it is plain JSON data (a function or a Date is left out). */
function jsonable(v) {
  try {
    const back = JSON.parse(JSON.stringify(v));
    return v === undefined ? undefined : back;
  } catch {
    return undefined;
  }
}

function clean(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

// ---- collections -----------------------------------------------------------------------------------------------------

/** A collection's zod schema: it is a schema, or a function of Astro's `{ image }` helper that returns one. */
function schemaOfCollection(c, image) {
  const s = c?.schema;
  if (typeof s === 'function' && !defOf(s)) {
    if (!image) throw new Error('a collection schema is a function of { image }; pass `helpers.image` (loadAstroContent does).');
    return s({ image });
  }
  return s;
}

/**
 * The Markstage schema descriptor for a content config's collections.
 * @param {Record<string, any>} collections the config's `collections` export (name -> defineCollection(...)); a schema may be a function
 * @param {ZodOptions} [options]
 * @param {{ image?: () => any }} [helpers] the `image` a `({ image }) => ...` schema receives: a zod schema marked `markstage:image`
 */
export function zodSchema(collections, options = {}, helpers = {}) {
  const roles = { ...ROLES, ...(options.roles ?? {}) };
  const out = { version: SCHEMA_VERSION, source: 'astro', collections: {}, singletons: {} };
  for (const [name, c] of Object.entries(collections ?? {})) {
    const schema = schemaOfCollection(c, helpers.image);
    if (!defOf(schema)) continue; // a collection without a zod schema has nothing to describe
    const entry = describe(schema, name, options, roles);
    if (entry.type !== 'object') continue; // a data collection's entry is an object
    out.collections[name] = { format: { data: 'json' }, entry };
  }
  return out;
}

// ---- loading the config ----------------------------------------------------------------------------------------------

let hooked = false;
function ensureHooks() {
  if (hooked) return;
  hooked = true;
  register('./astro-hooks.mjs', import.meta.url);
}

/**
 * Imports an Astro content config and describes its collections.
 * @param {string} configFile absolute path of src/content.config.ts
 * @param {ZodOptions} [options]
 * @returns {Promise<{ described: any, policy: typeof zodPolicy, names: string[], validate: (collection: string, data: unknown) => { ok: boolean, issues: { path: string, message: string }[] } }>}
 */
export async function loadAstroContent(configFile, options = {}) {
  ensureHooks();
  const from = pathToFileURL(configFile).href;
  const mod = await import(`${from}?t=${fs.statSync(configFile).mtimeMs}`);
  const collections = mod.collections ?? mod.default?.collections;
  if (!collections || typeof collections !== 'object') throw new Error('it does not export `collections`.');
  // the stand-in the config itself imported (the hook answers both with one module): its `image` helper
  const standIn = await import(`astro:content?from=${encodeURIComponent(from)}`);
  const described = zodSchema(collections, options, { image: standIn.image });
  const validate = (name, data) => {
    const schema = schemaOfCollection(collections[name], standIn.image);
    if (!defOf(schema)) return { ok: true, issues: [] };
    const r = schema.safeParse(data);
    if (r.success) return { ok: true, issues: [] };
    return { ok: false, issues: (r.error.issues ?? []).map((i) => ({ path: (i.path ?? []).join('.'), message: i.message })) };
  };
  return { described, policy: zodPolicy, names: Object.keys(described.collections), validate };
}

/**
 * The options loadAstroContent takes, from the site config's `schema` (`{ astro, options, labels, collections }`):
 * its `options`, plus `labels` (a choice's labels by field name: `{ spacing: { normal: 'Normal', wide: 'Wide' } }`).
 * Throws an Error that says what is wrong with `labels`.
 * @param {{ options?: ZodOptions, labels?: unknown }} schema
 * @returns {ZodOptions}
 */
export function astroOptions(schema) {
  const labels = schema?.labels;
  const plain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
  if (labels !== undefined && !(plain(labels) && Object.values(labels).every((m) => plain(m) && Object.values(m).every((l) => typeof l === 'string'))))
    throw new Error('schema.labels must name each field\'s labels by value, e.g. { spacing: { normal: "Normal", wide: "Wide" } }.');
  return labels === undefined ? (schema?.options ?? {}) : { ...(schema?.options ?? {}), labels };
}

/**
 * The name of the content-config collection a Markstage collection is, or undefined. An Astro loader does not
 * reveal its folder, so: the collection's `names` entry (config `schema.collections`: { markstageId: 'astroName' }),
 * else the same name, else the name of its folder ("src/content/pages" is `pages`).
 * @param {{ names: string[] }} content what loadAstroContent returned
 * @param {{ id: string, dir?: string }} c a collection of the site config
 * @param {Record<string, string>} [names]
 */
export function astroCollectionFor(content, c, names = {}) {
  const tries = [names[c.id], c.id, c.dir && path.basename(String(c.dir).replace(/\/+$/, ''))];
  return tries.find((n) => typeof n === 'string' && content.names.includes(n));
}

/**
 * The JSON engine's save policy for zod schemas: an optional field with nothing in it, or with the value zod would
 * fill in anyway (`.default(x)`), is left out of the file (zod refuses `null`, and often `""`, where a value is
 * optional; a default needs no key; lists and objects stay, an insert needs them); a required field keeps its empty value, so the editor shows what is still to fill in.
 */
export const zodPolicy = Object.freeze({
  omit(value, field) {
    if (!field?.optional) return false;
    if (value === '' || value === null) return true;
    // an unticked checkbox zod may leave out (no default of its own) means the same as no key
    if (field.type === 'checkbox' && field.default === undefined && value === false) return true;
    // a list or an object stays (an insert needs the list to be there); a plain value equal to its default goes
    return field.default !== undefined && typeof value !== 'object' && value === field.default;
  },
});
