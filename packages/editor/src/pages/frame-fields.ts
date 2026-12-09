// Which of the fields a page says it draws the editor takes from it (security review 3 Nov 2026, S2). The page in
// the frame is the site's own: its code, a third-party tag or raw HTML in a draft runs there and can send the page
// agent's messages too, so the page's word is only a hint. A field is taken only when the editor's own schema (the
// server's, or the one read from the entry) has it inside a page section, of a kind that matches, and it is not one
// of the keys that never come from a page (code injection, status, SEO, author) or that the site keeps out of the
// editor. Text and rich text are edited in place; the other kinds only open the field in the panel.
import { fieldAt } from '@markstage/core/json';
import type { BoundField, Field } from './types';

type Data = Record<string, unknown>;

/** An object's role, as schema.ts roleOf reads it (kept here so this file has no editor imports: unit-tested in node). */
const roleOf = (f: Extract<Field, { type: 'object' }>) => f.role ?? (('src' in f.fields && 'alt' in f.fields && 'image') || ('text' in f.fields && 'href' in f.fields && 'link') || undefined);

/** Keys a page never names for the editor, at any depth: they change through their own screens, never on the page. */
const NEVER = new Set(['codeInjection', 'draft', 'publishAt', 'protected', 'seo', 'author', 'authors', '_lock', '__proto__', 'prototype', 'constructor']);
/** In-place editing is for words: an address or a picture's file is set in the panel. */
const NOT_INLINE = new Set(['href', 'src', 'url', 'uri', 'id', 'discriminant']);
const IN_SECTION = /^sections\.\d+\.[A-Za-z0-9_.-]+$/;

/** A top-level field a JSON collection declares (config `settings`, core site-config.mjs pageFieldOf): its type, key and alt key. */
export interface TopField {
  type: string;
  key: string;
  alt?: string;
}

/**
 * The declared field a page path stands for: its key, or for a picture kept as an object ({src, alt}) the object
 * (`photo` for `photo.src`). Null when the path is none of them.
 */
export function topFieldOf(top: readonly TopField[], path: string): TopField | null {
  return top.find((t) => t.key === path || (t.type === 'image' && t.key === `${path}.src`)) ?? null;
}

/**
 * In-place editing of a declared field: its words are typed on the page, a picture opens it in the panel. A text or
 * textarea field holds plain text, so the page's word for it must be text: one that calls it rich or Markdown (or a
 * forged message) would let markup into a plain-text field.
 */
const TOP_KINDS: Record<string, BoundField['kind'][]> = { text: ['text'], textarea: ['text'], image: ['image'] };

/**
 * May the editor take `f` from the page? (`hidden`: the site's hiddenFields.) `parts`: on the site's settings page
 * (config `settings`), the named parts of its entry: a field is taken when it is inside one of them (and is not one of the
 * keys that never come from a page), instead of inside a section. `top`: the top-level fields the collection declares
 * (an author's name, bio and photo): one of them is taken as the config says it is, whatever the schema reads.
 */
export function frameFieldOk(f: BoundField, root: Field, data: Data, hidden: (path: string) => boolean, parts: string[] | null = null, top: readonly TopField[] = []): boolean {
  if (hidden(f.path)) return false;
  const segs = f.path.split('.');
  if (segs.some((s) => NEVER.has(s))) return false;
  const declared = topFieldOf(top, f.path);
  if (declared) {
    if (!(TOP_KINDS[declared.type] ?? []).includes(f.kind)) return false;
    // words are typed in place, never an address or a file (a text field named "url"): those are set in the panel
    return f.kind === 'image' || !NOT_INLINE.has(segs[segs.length - 1]!);
  }
  if (parts ? !parts.includes(segs[0]!) : !IN_SECTION.test(f.path)) return false;
  const field = fieldAt(root, f.path, data) as Field | undefined;
  if (!field) return false;
  switch (f.kind) {
    case 'text':
    case 'rich':
    case 'markdown':
      return field.type === 'text' && !NOT_INLINE.has(segs[segs.length - 1]);
    case 'image':
      return field.type === 'image' || (field.type === 'object' && roleOf(field) === 'image');
    case 'link':
      return field.type === 'url' || (field.type === 'object' && roleOf(field) === 'link');
    case 'list':
      return field.type === 'array';
    default:
      return false;
  }
}

/** The fields of a page's `page:ready` the editor takes. */
export const frameFields = (fields: BoundField[], root: Field, data: Data, hidden: (path: string) => boolean, parts: string[] | null = null, top: readonly TopField[] = []): BoundField[] =>
  fields.filter((f) => frameFieldOk(f, root, data, hidden, parts, top));
