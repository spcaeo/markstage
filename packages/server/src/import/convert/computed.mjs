// Computed props of a converter rule (docs/IMPORT.md "Rules reference", "Computed props"): values the old HTML does not
// hold but the new page needs.
//   slug     {from: 'slug', select?, of?, unique?}      the heading id of an element's text, as the site's headings get it
//   counter  {from: 'counter', scope?, start?, step?, name?}   a number that counts up: per block, per rule, or per page
//   toc      {from: 'toc', levels?, nested?, href?, max?}     the page's headings with their ids, for a table-of-contents component
// The ids are made by @markstage/core/headings (github-slugger, the package Astro itself gives heading ids with), one
// slugger for the page and in the order the headings stand, so a link to `#id` finds the heading. Pure.
import { createSlugger, headingSlug } from '@markstage/core/headings';

// what a toc prop holds until the whole page is read (its headings are not all known before)
export const LATER = Symbol('later');

export const COMPUTED = new Set(['slug', 'counter', 'toc']);
export const COUNTER_SCOPES = ['block', 'rule', 'page'];
export const TOC_LEVELS = [2, 3];
// a table of contents is read by the editor as a list in a component's setting: a few hundred entries is already a long one
export const TOC_MAX = 200;

/** The state of one page's conversion: its slugger for `slug` props, its counters. */
export function createPage() {
  return { slug: createSlugger(), counters: new Map() };
}

/** A copy of the counters, to put back when a rule is not used after all. */
export const snapshot = (page) => new Map(page.counters);
export const restore = (page, saved) => {
  page.counters = new Map(saved);
};

/**
 * The next number of a counter source `s` ({scope, start, step, name, key}). `block` is the Map of the wrapper (or of
 * the one `items` list) being read: it starts again for each.
 */
export function nextCount(page, s, block) {
  const store = s.scope === 'block' ? block : page.counters;
  const key = s.scope === 'page' ? `page:${s.name}` : s.scope === 'rule' ? `rule:${s.key}` : s.key;
  const n = store.has(key) ? store.get(key) + s.step : s.start;
  store.set(key, n);
  return n;
}

/** The slug of a text for a `slug` prop: unique on the page unless the source says `unique: false`. */
export const slugOf = (page, text, unique) => (unique ? page.slug(text) : headingSlug(text));

/**
 * A table of contents from `headings` ([{depth, text, id}], in order): the ones at `levels` as [{text, id, depth,
 * href?}], or with `nested` each heading holding the deeper ones that follow it as `children`. At most `max` headings
 * (`cut` is called with how many were left out).
 */
export function tocOf(headings, { levels = TOC_LEVELS, nested = false, href = false, max = TOC_MAX } = {}, cut = () => {}) {
  const all = headings.filter((h) => levels.includes(h.depth) && h.text);
  if (all.length > max) cut(all.length - max);
  const wanted = all.slice(0, max);
  const item = (h) => ({ text: h.text, id: h.id, depth: h.depth, ...(href ? { href: `#${h.id}` } : {}) });
  if (!nested) return wanted.map(item);
  const roots = [];
  const stack = [];
  for (const h of wanted) {
    const it = item(h);
    while (stack.length && stack[stack.length - 1].depth >= h.depth) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) (parent.children ??= []).push(it);
    else roots.push(it);
    stack.push(it);
  }
  return roots;
}

/** Headings from the tidied tree (a JSON page's text between its sections): [{depth, text, id}] in order. */
export function headingsOfTree(root, textOf) {
  const next = createSlugger();
  const out = [];
  const walk = (n) => {
    for (const c of n.children ?? []) {
      if (!c.tag) continue;
      if (/^h[1-6]$/.test(c.tag)) {
        const text = textOf(c).replace(/\s+/g, ' ').trim();
        out.push({ depth: Number(c.tag[1]), text, id: next(text) });
      } else walk(c);
    }
  };
  walk(root);
  return out;
}
