// What a rule's sources read from an old block (docs/IMPORT.md "Rules reference"): the text, Markdown, links, pictures,
// lists, question and answer pairs, items, computed values and conditions a prop asks for. Pure.
import { LATER, nextCount, slugOf } from './computed.mjs';
import { allMatches, firstMatch, matchSet, parseSelector } from './selector.mjs';
import { SKIPPED, classesOf, kids, textIn } from './tree.mjs';
import { holds } from './when.mjs';
import { isObj } from './rules-check.mjs';

export const HEADINGS = 'h1, h2, h3, h4, h5, h6';

const TAGS = Object.fromEntries(['a', 'img', 'p', 'li', 'details', 'summary'].map((t) => [t, parseSelector(t)]));
const skipSet = SKIPPED;
export const HEAD_SEL = parseSelector(HEADINGS);

/** The first element under `n` (not `n`) that matches, depth first. */
export const find = (n, sel) => firstMatch(n, sel, skipSet);

/** Every element under `n` that matches, the outermost only. */
const findAll = (n, sel) => allMatches(n, sel, { skip: skipSet });

export const words = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const empty = (v) => v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);
export const NUMBERED = /^\s*(?:q(?:uestion)?\s*)?\d{1,3}\s*[.):-]\s*/i;

/** A copy of `n` without the elements `sel` matches. */
function without(n, sel) {
  if (!sel) return n;
  const gone = matchSet(n, sel);
  const copy = (x) => (x.text !== undefined ? x : { ...x, children: (x.children ?? []).filter((c) => !gone.has(c)).map(copy) });
  return copy(n);
}

/**
 * What a rule's sources read from a wrapper. `md(node)`: the node as Markdown (links and pictures put to their new
 * places); `image(url, node)` and `link(url)` as for the Markdown; `src(node)`: an image's real address. `block(node)`
 * and `ruleInside(node)` are the rules' own: what a rule makes of an element ({item} | {drop} | {keep} | null), and
 * whether a rule matches something inside it (for the `blocks` source). `linkAttrs(url, oldAttrs)`: a link's target and
 * rel by the link rules, `absOf(href)` the old address made absolute; `size(url, img)`: a picture's {width, height}.
 */
export function reader({ md, mdNested, html, image, link, href, src, page, block: blockOf, ruleInside, linkAttrs = null, absOf = () => null, size = null }) {
  const linkOf = (a) => {
    if (!a) return null;
    const to = href(a.attrs.href);
    const text = textIn(a);
    if (!to && !text) return null;
    // the link rules' target and rel (docs/IMPORT.md "Link rules"), from the old address before it was mapped
    const abs = to && linkAttrs ? absOf(a.attrs.href) : null;
    return { href: to ?? '', text, ...(abs ? linkAttrs(abs, a.attrs) : {}) };
  };
  const imageOf = (img) => {
    if (!img) return null;
    const u = src(img);
    if (!u) return null;
    const to = image(u, img);
    if (!to) return null;
    // width and height, from the file when the converter brought it in, else from the old <img> (convert/pictures.mjs)
    const wh = size?.(u, img);
    return { src: to, alt: String(img.attrs.alt ?? '').trim(), ...(wh?.width && wh?.height ? { width: wh.width, height: wh.height } : {}) };
  };
  const only = (tag) => TAGS[tag];
  // the first <a> or <img>: the wrapper itself, else in it; with a selector, the match itself or the first in it
  const firstOf = (el, sel, tag) => {
    const at = sel ? find(el, sel) : el;
    if (!at) return null;
    return at.tag === tag ? at : find(at, only(tag));
  };
  const allOf = (el, sel, tag) => (sel ? findAll(el, sel) : [el]).flatMap((at) => (at.tag === tag ? [at] : findAll(at, only(tag))));

  /** Q/A pairs: by <details> (or the given question headings), each answer what follows up to the next question. */
  function qa(el, s) {
    const isQuestion = s.question ? matchSet(el, s.question) : null;
    const isQ = (n) => (isQuestion ? isQuestion.has(n) : n.tag === 'details');
    const qs = s.question ? findAll(el, s.question) : findAll(el, TAGS.details);
    const out = [];
    // where each question stands (its parent and its place among the parent's children), found in one walk
    const place = new Map();
    if (qs.length) placesIn(el, place);
    for (const q of qs) {
      const parent = place.get(q)?.parent ?? null;
      let question;
      let answer = '';
      if (q.tag === 'details') {
        const summary = kids(q).find((c) => c.tag === 'summary');
        question = textIn(summary);
        answer = md({ tag: 'div', attrs: {}, children: (q.children ?? []).filter((c) => c !== summary) });
      } else question = textIn(q);
      if (!answer.trim() && parent) {
        // the answer follows the question (a heading, or a toggle with an empty inside), up to the next question
        const sib = parent.children ?? [];
        const after = [];
        for (let i = place.get(q).index + 1; i < sib.length; i++) {
          const x = sib[i];
          if (x.tag && (isQ(x) || (s.question && /^h[1-6]$/.test(x.tag) && Number(x.tag[1]) <= Number(q.tag[1] ?? 9)))) break;
          after.push(x);
        }
        answer = md({ tag: 'div', attrs: {}, children: after });
      }
      if (s.trimNumber) question = question.replace(NUMBERED, '');
      if (question) out.push({ question, answer: answer.trim() });
    }
    return out;
  }

  function read(s, el, nested = false, block = null) {
    switch (s.from) {
      case 'value':
        return s.value;
      case 'heading':
        return textIn(find(el, s.select ?? HEAD_SEL));
      case 'text':
        return textIn(s.select ? find(el, s.select) : find(el, TAGS.p));
      case 'markdown': {
        // the wrapper's own inside (never the wrapper again: its rule would match it once more)
        const n = s.select ? find(el, s.select) : { tag: 'div', attrs: {}, children: el.children ?? [] };
        return n ? (nested ? mdNested : md)(without(n, s.exclude)).trim() : '';
      }
      case 'html': {
        const n = s.select ? find(el, s.select) : { tag: 'div', attrs: {}, children: el.children ?? [] };
        return n && html ? html(without(n, s.exclude)).trim() : '';
      }
      case 'list':
        return findAll(el, s.select ?? TAGS.li).map((n) => md(without(n, s.exclude)).trim()).filter(Boolean);
      case 'link':
        return linkOf(firstOf(el, s.select, 'a'));
      case 'links':
        return allOf(el, s.select, 'a').map(linkOf).filter(Boolean);
      case 'image':
        return imageOf(firstOf(el, s.select, 'img'));
      case 'images':
        return allOf(el, s.select, 'img').map(imageOf).filter(Boolean);
      case 'attr': {
        const n = s.select ? find(el, s.select) : el;
        const v = n?.attrs?.[s.name];
        return v === undefined ? null : String(v).trim();
      }
      case 'hasClass': {
        const n = s.select ? find(el, s.select) : el;
        return Boolean(n && classesOf(n).includes(s.name));
      }
      case 'qa':
        return qa(el, s);
      case 'items': {
        // a counter of scope "block" counts the items of this one list
        const shared = new Map();
        return findAll(el, s.select ?? TAGS.li)
          .map((item) => objectOf(s.fields, item, shared).value)
          .filter((o) => o && !empty(o));
      }
      case 'blocks':
        return blocks(el, s);
      case 'pick': {
        const hit = s.cases.find((c) => holds(c.when, el));
        return hit ? hit.value : s.default;
      }
      case 'slug': {
        const said = s.of ? read(s.of, el, nested, block) : textIn(find(el, s.select ?? HEAD_SEL));
        return typeof said === 'string' && said.trim() ? slugOf(page, said.trim(), s.unique) : '';
      }
      case 'counter':
        return nextCount(page, s, block ?? new Map());
      default:
        return null;
    }
  }

  /**
   * The old block's inside as converted items (docs/IMPORT.md "Nested components"): [{component, props, children?}] for
   * what a rule makes (a JSON page: {discriminant, value}), and {markdown} for the text between, in the order it stands.
   * Without `select` the block's own inside; with it, each match. What no rule matches but holds something a rule
   * matches is looked into, so the pieces come out by themselves. Data only: nothing here is code.
   */
  function blocks(el, s) {
    const items = [];
    let pending = [];
    const flush = () => {
      if (!pending.length) return;
      const text = md({ tag: 'div', attrs: {}, children: pending }).trim();
      if (text) items.push({ markdown: text });
      pending = [];
    };
    const walk = (container) => {
      for (const c of container.children ?? []) {
        if (!c.tag) pending.push(c);
        else if (SKIPPED.has(c.tag)) continue;
        else take(c, true);
      }
    };
    // an element: what a rule makes of it, or its inside when it holds something a rule matches, else its Markdown
    const take = (c, joined) => {
      const made = blockOf(c);
      if (made?.item) {
        flush();
        items.push(made.item);
      } else if (made?.drop) return;
      else if (!made?.keep && ruleInside(c)) {
        flush();
        walk(c);
        flush();
      } else if (joined) pending.push(c);
      else {
        pending.push(c);
        flush();
      }
    };
    const from = s.exclude ? without(el, s.exclude) : el;
    if (s.select) for (const n of findAll(from, s.select)) take(n, false);
    else walk(from);
    flush();
    return items;
  }

  /**
   * {value, missing, later}: the props of `fields` read from `el`; `missing` the first required one that found nothing;
   * `later` the table-of-contents props, which wait for the whole page (their place in `value` holds LATER).
   */
  function objectOf(fields, el, block = new Map()) {
    const value = {};
    const later = [];
    let missing = null;
    for (const [k, s] of fields) {
      if (s.from === 'toc') {
        value[k] = LATER;
        later.push([k, s]);
        continue;
      }
      const v = read(s, el, false, block);
      if (empty(v)) {
        if (s.required && !missing) missing = k;
        continue;
      }
      value[k] = v;
    }
    return { value, missing, later };
  }

  return { read, objectOf };
}

/** Every element under `root`: its parent and its place among the parent's children, in one walk. */
function placesIn(root, place) {
  (root.children ?? []).forEach((c, index) => {
    if (!c.tag) return;
    place.set(c, { parent: root, index });
    placesIn(c, place);
  });
}

