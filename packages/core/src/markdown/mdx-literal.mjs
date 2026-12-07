// Data written as code inside an MDX component's setting (docs/MDX.md "Lists and groups"): `items={[{ q: 'Why?', a:
// 'Because.' }]}`. The reader (mdx.mjs) turns an expression that is only data (strings, numbers, true, false, null,
// lists and objects of those) into a `json` setting a writer can change; this file reads and writes that data.
//
//   dataOf(node)                          the data an expression (an ESTree node) stands for, or NOT_DATA
//   patchText(source, node, old, next)    `next` written in place of `old`: only the leaves that differ change, each in its
//                                         own quote style; null when the shape changed (a row added, moved or deleted)
//   serialize(value, style)               the whole data again, in the style of the one it replaces (quotes, bare keys,
//                                         one line or a row each, trailing commas, the indent)
//   styleOf(source, node)                 that style, read from the old text
//
// Only data is ever written: a value that is not data (a function, NaN, an object with a `__proto__` key) throws, and
// the caller leaves the source as it was.

export const NOT_DATA = Symbol('not data');
const IDENT = /^[A-Za-z_$][\w$]*$/;
const FORBIDDEN_KEYS = new Set(['__proto__']);

/** The data an ESTree expression stands for, or NOT_DATA when it is code (a call, a name, a spread, a computed key...). */
export function dataOf(n) {
  switch (n?.type) {
    case 'Literal':
      return n.regex || n.bigint !== undefined ? NOT_DATA : n.value;
    case 'TemplateLiteral':
      return n.expressions.length || n.quasis.length !== 1 ? NOT_DATA : n.quasis[0].value.cooked ?? NOT_DATA;
    case 'UnaryExpression':
      return (n.operator === '-' || n.operator === '+') && n.argument.type === 'Literal' && typeof n.argument.value === 'number' ? (n.operator === '-' ? -n.argument.value : n.argument.value) : NOT_DATA;
    case 'ArrayExpression': {
      const out = [];
      for (const e of n.elements) {
        const v = dataOf(e);
        if (v === NOT_DATA) return NOT_DATA;
        out.push(v);
      }
      return out;
    }
    case 'ObjectExpression': {
      const out = {};
      for (const p of n.properties) {
        const key = keyOf(p);
        if (key === null || key in out) return NOT_DATA; // a spread, a method, a computed key, a repeated key
        const v = dataOf(p.value);
        if (v === NOT_DATA) return NOT_DATA;
        out[key] = v;
      }
      return out;
    }
    default:
      return NOT_DATA;
  }
}

function keyOf(p) {
  if (p?.type !== 'Property' || p.kind !== 'init' || p.computed || p.method || p.shorthand) return null;
  const k = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' && (typeof p.key.value === 'string' || typeof p.key.value === 'number') ? String(p.key.value) : null;
  return k === null || FORBIDDEN_KEYS.has(k) ? null : k;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** True when `a` and `b` are the same data. */
export function sameData(a, b) {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameData(x, b[i]));
  if (isObject(a)) {
    if (!isObject(b)) return false;
    const [ka, kb] = [Object.keys(a), Object.keys(b)];
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && sameData(a[k], b[k]));
  }
  return Object.is(a, b) || a === b;
}

/** Throws when `v` is not data this file may write. */
function check(v) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('A number must be finite.');
    return;
  }
  if (Array.isArray(v)) return void v.forEach(check);
  if (isObject(v) && Object.getPrototypeOf(v) === Object.prototype) {
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_KEYS.has(k)) throw new Error(`The key "${k}" is not allowed.`);
      check(x);
    }
    return;
  }
  throw new Error('Only text, numbers, true, false, null, lists and objects can be written here.');
}

/** A JS string literal in `quote` (' " or `). */
export function stringLiteral(s, quote = '"') {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (ch === '\\') out += '\\\\';
    else if (ch === quote) out += `\\${ch}`;
    else if (ch === '\n') out += quote === '`' ? '\n' : '\\n';
    else if (ch === '\r') out += '\\r';
    else if (c < 0x20 || c === 0x7f || c === 0x2028 || c === 0x2029) out += `\\u${c.toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  if (quote === '`') out = out.replace(/\$\{/g, '\\${');
  return quote + out + quote;
}

const quoteOf = (n) => (n?.type === 'TemplateLiteral' ? '`' : n?.type === 'Literal' && typeof n.value === 'string' && /^['"]/.test(n.raw ?? '') ? n.raw[0] : null);

/** A leaf (text, number, true, false, null) written like the leaf `node` it replaces. */
function leafText(v, node) {
  if (typeof v === 'string') return stringLiteral(v, quoteOf(node) ?? '"');
  return String(v);
}

/**
 * `source` for the expression `node` with `next` written in place of `old`, changing only the leaves that differ.
 * Null when the shape differs (an item added, removed or moved): the caller then writes everything again.
 */
export function patchText(source, node, old, next) {
  check(next);
  const edits = [];
  const walk = (n, a, b) => {
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && n.type === 'ArrayExpression' && a.every((x, i) => walk(n.elements[i], x, b[i]));
    if (isObject(a)) {
      if (!isObject(b) || n.type !== 'ObjectExpression') return false;
      const [ka, kb] = [Object.keys(a), Object.keys(b)];
      return ka.length === kb.length && ka.every((k, i) => k === kb[i] && walk(n.properties[i].value, a[k], b[k]));
    }
    if (Array.isArray(b) || isObject(b)) return false;
    if (!sameData(a, b)) edits.push({ start: n.start, end: n.end, text: leafText(b, n) });
    return true;
  };
  if (!walk(node, old, next)) return null;
  let out = source;
  for (const e of edits.sort((x, y) => y.start - x.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out.slice(node.start, node.end + (out.length - source.length));
}

/**
 * How `node`'s text is laid out. `source` is the element's text; `attrAt` the offset the attribute starts at.
 * @returns {{ quote: string, bareKeys: boolean, spaced: boolean, layout: 'inline' | 'rows' | 'expanded', unit: string, base: string, trailing: boolean }}
 */
export function styleOf(source, node, attrAt = node.start) {
  let quote = null;
  let bare = null;
  let spaced = null;
  const visit = (n) => {
    if (!n) return;
    if (quote === null) quote = quoteOf(n);
    if (n.type === 'ObjectExpression' && spaced === null && n.properties.length) spaced = /\s/.test(source[n.start + 1] ?? '');
    if (n.type === 'Property' && bare === null && !n.computed) bare = n.key.type === 'Identifier';
    for (const k of ['elements', 'properties']) for (const c of n[k] ?? []) visit(c);
    if (n.type === 'Property') {
      if (quote === null && n.key.type === 'Literal') quote = quoteOf(n.key);
      visit(n.value);
    }
  };
  visit(node);
  const text = source.slice(node.start, node.end);
  const lineStart = source.lastIndexOf('\n', attrAt - 1) + 1;
  const base = /^[ \t]*/.exec(source.slice(lineStart))[0];
  let layout = 'inline';
  if (text.includes('\n')) {
    const rowsOnly = node.type === 'ArrayExpression' && node.elements.every((e) => !e || !source.slice(e.start, e.end).includes('\n'));
    layout = rowsOnly ? 'rows' : 'expanded';
  }
  // one level in: the indent of the first inner line, less the base
  const inner = /\n([ \t]+)\S/.exec(text)?.[1] ?? '';
  const unit = inner.startsWith(base) && inner.length > base.length ? inner.slice(base.length) : '  ';
  return { quote: quote ?? '"', bareKeys: bare ?? false, spaced: spaced ?? true, layout, unit, base, trailing: /,\s*[\]}]$/.test(text) };
}

/** The data as text in `style` (check()ed first: only data is written). */
export function serialize(value, style) {
  check(value);
  const { quote, bareKeys, spaced, layout, unit, base, trailing } = style;
  const ind = (d) => base + unit.repeat(d);
  const key = (k) => (bareKeys && IDENT.test(k) ? k : stringLiteral(k, quote === '`' ? '"' : quote));
  const one = (v, depth) => {
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      const inline = layout === 'inline' || (layout === 'rows' && depth > 0);
      if (inline) return `[${v.map((x) => one(x, depth + 1)).join(', ')}]`;
      return `[\n${v.map((x) => `${ind(depth + 1)}${one(x, depth + 1)}`).join(',\n')}${trailing ? ',' : ''}\n${ind(depth)}]`;
    }
    if (isObject(v)) {
      const entries = Object.entries(v);
      if (!entries.length) return '{}';
      const inline = layout === 'inline' || (layout === 'rows' && depth > 0);
      if (inline) return spaced ? `{ ${entries.map(([k, x]) => `${key(k)}: ${one(x, depth + 1)}`).join(', ')} }` : `{${entries.map(([k, x]) => `${key(k)}: ${one(x, depth + 1)}`).join(', ')}}`;
      return `{\n${entries.map(([k, x]) => `${ind(depth + 1)}${key(k)}: ${one(x, depth + 1)}`).join(',\n')}${trailing ? ',' : ''}\n${ind(depth)}}`;
    }
    return typeof v === 'string' ? stringLiteral(v, quote) : String(v);
  };
  return one(value, 0);
}
