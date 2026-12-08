// The words and the settings model of MDX components (no DOM, so tests run it in Node): what a card says, which
// settings a writer may change and how, and the guard that keeps the imports and exports as they are.
import { importedNames, type richOf } from '@markstage/core';
import type { Node as PMNode } from '@tiptap/pm/model';

export type Prop = { name: string | null; kind: 'string' | 'number' | 'boolean' | 'json' | 'expression' | 'spread'; value: unknown };

/** One prop as the card shows it: type="tip", height={240}, animate, data={…}. */
export function propText(p: Prop): string {
  if (p.kind === 'spread') return `{${String(p.value)}}`;
  if (p.kind === 'string') return `${p.name}="${String(p.value)}"`;
  if (p.kind === 'boolean') return p.value === true ? String(p.name) : `${p.name}={false}`;
  if (p.kind === 'number') return `${p.name}={${String(p.value)}}`;
  if (p.kind === 'json') return Array.isArray(p.value) ? `${p.name}={[${p.value.length}]}` : `${p.name}={{…}}`;
  return `${p.name}={…}`;
}

/** What a component is called on its card: its name, or "Fragment" for <>…</>. */
export const componentName = (attrs: { name?: unknown }) => (attrs.name ? String(attrs.name) : 'Fragment');

const COMMENT = /^\{\s*\/\*[\s\S]*\*\/\s*\}$/;

/** What a piece of code says about itself, in a line of plain words. */
export function codeWords(kind: string, source: string): string {
  if (kind === 'esm') {
    const names = importedNames(source);
    if (names.length) return `Uses ${names.length} component${names.length === 1 ? '' : 's'}: ${names.join(', ')}. Code at the top of the file, kept as written.`;
    return 'Code at the top of the file, kept as written.';
  }
  if (kind === 'block') return 'This part holds code over several lines, so it is kept as written. Change it in Source mode.';
  if (COMMENT.test(source.trim())) return 'A note in the code, not shown on the page.';
  return 'Code the site works out when it builds the page.';
}

/** One setting in the side panel: a text box, a number, an on/off switch, a list or group of fields, or code shown as written. */
export type PropField =
  /** `rich`: the text is Markdown, edited with the small rich-text editor (docs/MDX.md "Rich text in a setting") */
  | { index: number; label: string; control: 'text' | 'number'; value: string; rich?: boolean }
  | { index: number; label: string; control: 'switch'; value: boolean }
  | { index: number; label: string; control: 'code'; value: string; hint: string }
  | { index: number; label: string; control: 'list'; value: string; shape: JsonShape; rows: Row[]; noun: string; rich: string[] }
  | { index: number; label: string; control: 'group'; value: string; shape: JsonShape; rows: Row[]; rich: string[] };

// ---- lists and groups of data (docs/MDX.md "Lists and groups") --------------------------------------------------
// A `json` setting is a list or an object of plain data. The panel edits it as text boxes: a list of objects is a row
// for each item with a box for each field; a list of words, numbers or flags is a row each; an object is a box for each
// field. What a box holds is text; the column's kind (text, number, on/off) says what it is written back as.

export type Cell = 'text' | 'number' | 'boolean';
export type Column = { key: string; label: string; cell: Cell };
/** `list`: a list of objects; `words`: a list of single values; `group`: one object. */
export type JsonShape = { shape: 'list' | 'words' | 'group'; columns: Column[] };
/** The text of each field of a row, by key; a key a row never had is missing (and stays missing). */
export type Row = Record<string, string>;

const WORD = 'value';
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const cellOf = (v: unknown): Cell | null | undefined => (typeof v === 'string' ? 'text' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : v === null ? null : undefined);
const cellText = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
/** "headingLevel" / "cta_text" -> "Heading level" / "Cta text" */
export function keyLabel(key: string): string {
  const s = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim().toLowerCase();
  return s ? s[0]!.toUpperCase() + s.slice(1) : key;
}

/** The columns of a list of objects or one object (keys in the order met; a key with two kinds of value: not editable). */
function columnsOf(objects: Record<string, unknown>[]): Column[] | null {
  const kinds = new Map<string, Cell | null>();
  for (const o of objects) {
    for (const [k, v] of Object.entries(o)) {
      const c = cellOf(v);
      if (c === undefined) return null; // a list or an object inside: shown as code
      const was = kinds.get(k);
      if (was && c && was !== c) return null;
      if (!kinds.has(k) || (was === null && c)) kinds.set(k, c);
    }
  }
  return [...kinds].map(([key, cell]) => ({ key, label: keyLabel(key), cell: cell ?? 'text' }));
}

/** How a data setting is edited, or null when it is shown as code (nested lists, mixed kinds, an empty list). */
export function jsonShape(value: unknown): JsonShape | null {
  if (Array.isArray(value)) {
    if (!value.length) return null; // the fields of its items are not known yet
    if (value.every(isObject)) {
      const columns = columnsOf(value as Record<string, unknown>[]);
      return columns?.length ? { shape: 'list', columns } : null;
    }
    const kinds = new Set(value.map(cellOf));
    if (kinds.has(undefined) || [...kinds].filter(Boolean).length > 1) return null;
    return { shape: 'words', columns: [{ key: WORD, label: 'Value', cell: ([...kinds].find(Boolean) as Cell | undefined) ?? 'text' }] };
  }
  if (isObject(value)) {
    const columns = columnsOf([value]);
    return columns?.length ? { shape: 'group', columns } : null;
  }
  return null;
}

/** The text of every field of `value`, row by row (one row for a group). */
export function rowsOf(value: unknown, shape: JsonShape): Row[] {
  if (shape.shape === 'group') return [Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, cellText(v)]))];
  return (value as unknown[]).map((item) => (shape.shape === 'words' ? { [WORD]: cellText(item) } : Object.fromEntries(Object.entries(item as Record<string, unknown>).map(([k, v]) => [k, cellText(v)]))));
}

/** What a typed text is as data in a column; undefined when it is not one (a number that is not a number). */
function typed(text: string, cell: Cell): string | number | boolean | null | undefined {
  if (cell === 'text') return text;
  if (cell === 'boolean') return text === 'true';
  const t = text.trim();
  if (t === '') return null;
  return Number.isFinite(Number(t)) ? Number(t) : undefined;
}

/** A blank new row: every field empty (a flag off). */
export const blankRow = (shape: JsonShape): Row => Object.fromEntries(shape.columns.map((c) => [c.key, c.cell === 'boolean' ? 'false' : '']));

/**
 * The data for `rows`: a row that reads as an item that was already there is that item again, as it was (a moved row
 * keeps its null and its odd spelling); the others are made from their text by the column's kind. Null when a number
 * box holds something that is not a number: nothing is written then.
 */
export function dataFromRows(rows: Row[], shape: JsonShape, old: unknown): unknown {
  const was = shape.shape === 'group' ? [old] : (old as unknown[]);
  const left = was.map((item, i) => ({ item, i, text: JSON.stringify(rowsOf(shape.shape === 'group' ? old : [item], shape)[shape.shape === 'group' ? 0 : 0]) }));
  const make = (row: Row): unknown => {
    const obj: Record<string, unknown> = {};
    for (const c of shape.columns) {
      if (row[c.key] === undefined) continue;
      const v = typed(row[c.key]!, c.cell);
      if (v === undefined) return undefined;
      obj[c.key] = v;
    }
    return shape.shape === 'words' ? obj[WORD] : obj;
  };
  const out: unknown[] = [];
  for (const row of rows) {
    const key = JSON.stringify(row);
    const hit = left.findIndex((l) => l.text === key);
    if (hit >= 0) out.push(left.splice(hit, 1)[0]!.item);
    else {
      const v = make(row);
      if (v === undefined) return null;
      out.push(v);
    }
  }
  return shape.shape === 'group' ? out[0] : out;
}

/** The props with setting `i` (a list or a group) written from `rows`; null when it cannot take them. */
export function withRows(props: Prop[], i: number, rows: Row[]): Prop[] | null {
  const p = props[i];
  const shape = p?.kind === 'json' ? jsonShape(p.value) : null;
  if (!p || !shape) return null;
  const value = dataFromRows(rows, shape, p.value);
  return value === null ? null : props.map((q, k) => (k === i ? { ...q, value } : q));
}

/** A noun for one item of a list called `name`: items -> item, categories -> category. */
export function nounOf(name: string | null): string {
  const n = (name ?? 'item').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  if (/ies$/.test(n)) return n.replace(/ies$/, 'y');
  if (/(ss|us)$/.test(n)) return n;
  return n.replace(/s$/, '') || 'item';
}

/** Which settings of a component hold rich text (core richOf: from the site config `components`). */
export type RichSpec = ReturnType<typeof richOf>;

/** The columns of a list or group setting `name` that hold Markdown: its declared fields (a list of words: the setting itself). */
function richColumns(name: string | null, shape: JsonShape, rich?: RichSpec): string[] {
  if (!rich || !name) return [];
  const keys = shape.shape === 'words' ? (rich.whole.has(name) ? [WORD] : []) : [...(rich.fields.get(name) ?? [])];
  return keys.filter((k) => shape.columns.some((c) => c.key === k && c.cell === 'text'));
}

/** The settings of a component, in the order written. `fixed`: the props could not be placed again, all read-only. */
export function propFields(props: Prop[], fixed = false, rich?: RichSpec): PropField[] {
  return props.map((p, index) => {
    const label = p.name ?? 'Spread';
    const shape = p.kind === 'json' && !fixed ? jsonShape(p.value) : null;
    if (shape) {
      const rows = rowsOf(p.value, shape);
      const richKeys = richColumns(p.name, shape, rich);
      if (shape.shape === 'group') return { index, label, control: 'group', value: JSON.stringify(p.value), shape, rows, rich: richKeys };
      return { index, label, control: 'list', value: JSON.stringify(p.value), shape, rows, noun: nounOf(p.name), rich: richKeys };
    }
    if (fixed || p.kind === 'expression' || p.kind === 'spread' || p.kind === 'json') {
      const value = p.kind === 'expression' || p.kind === 'spread' ? `{${String(p.value)}}` : p.kind === 'json' ? `{${JSON.stringify(p.value)}}` : propText(p);
      return { index, label, control: 'code', value, hint: fixed ? 'Kept as written here. Change it in Source mode.' : 'Code: kept as written. Change it in Source mode.' };
    }
    if (p.kind === 'boolean') return { index, label, control: 'switch', value: p.value === true };
    const isRich = p.kind === 'string' && !!p.name && !!rich?.whole.has(p.name);
    return { index, label, control: p.kind === 'number' ? 'number' : 'text', value: String(p.value ?? ''), ...(isRich ? { rich: true } : {}) };
  });
}

/**
 * The props with setting `i` changed to what the writer typed, or null when it is not a value it can take (a
 * number that is not one, or a setting that is code): nothing is written then. `multiline`: a rich-text setting keeps
 * its line breaks (paragraphs); any other text setting is one line.
 */
export function withProp(props: Prop[], i: number, typed: string | boolean, multiline = false): Prop[] | null {
  const p = props[i];
  if (!p) return null;
  let value: unknown;
  if (p.kind === 'boolean') value = typed === true || typed === 'true';
  else if (p.kind === 'number') {
    const t = String(typed).trim();
    if (t === '' || !Number.isFinite(Number(t))) return null;
    value = Number(t);
  } else if (p.kind === 'string') value = multiline ? String(typed) : String(typed).replace(/[\r\n]+/g, ' ');
  else return null;
  return props.map((q, k) => (k === i ? { ...q, value } : q));
}

/** The imports and exports of a document, in order, and how many of them open it. */
export function esmOf(doc: PMNode): { sources: string[]; lead: number } {
  const sources: string[] = [];
  let lead = 0;
  let leading = true;
  doc.forEach((n) => {
    const esm = n.type.name === 'mdxCode' && n.attrs.kind === 'esm';
    if (esm) sources.push(String(n.attrs.source));
    if (leading && esm) lead++;
    else leading = false;
  });
  return { sources, lead };
}

/** True when going from `before` to `after` keeps every import and export, in order, and those at the top there. */
export function esmKept(before: PMNode, after: PMNode): boolean {
  const was = esmOf(before);
  if (!was.sources.length) return true;
  const now = esmOf(after);
  return now.sources.join('\u0000') === was.sources.join('\u0000') && now.lead >= was.lead;
}
