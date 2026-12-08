// The selectors a converter rule's `select`, `exclude`, `question` and `match.selector` take (docs/IMPORT.md "Rules
// reference", "Selectors"): a small CSS subset, matched over the importer's parsed tree (`{tag, attrs, children}`).
//
//   tag  .class  .a.b  tag.class  *           what an element is
//   [attr]  [attr=value]  [attr~=value]       an attribute is there, equals, holds the word,
//   [attr^=value]  [attr$=value]  [attr*=value]   starts with, ends with, holds the text
//   :first-child  :last-child                 the first or last element of its parent
//   a b      b anywhere inside a              a > b     b directly inside a
//   > b      (first) directly inside the block the rule reads
//   a, b     either
//
// Anything else (an #id, +, ~, :not(), :nth-child(), a pseudo-element) is refused with the part named.
//
// Both the reading of a selector and the matching are linear. A selector is read in one pass by hand (no regular
// expression with a way to back up). Matching walks the tree once from the top, carrying which parts of each selector
// have matched on the way down in two small bit sets (an ancestor matched, the parent matched), so a node costs the
// number of parts of the selectors (at most 30 in all), never the depth of the tree or the length of its page.

export const SELECTOR_LIMITS = Object.freeze({ chars: 300, parts: 30, alternatives: 20 });

export class SelectorError extends Error {}
const refuse = (words) => {
  throw new SelectorError(words);
};

const SUPPORTED = 'a selector can use a tag, .class (several: .a.b), [attr], [attr=value], [attr~=value], [attr^=value], [attr$=value], [attr*=value], :first-child, :last-child, a space (inside), > (directly inside) and commas';
const IDENT = /[\w-]/;
const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
const isIdent = (c) => c !== undefined && IDENT.test(c);

/** The part of the text a refusal names, from `i`: "#id", ":not(.a)", "+", "::before". */
function partAt(s, i) {
  let j = i + 1;
  if (s[i] === '+' || s[i] === '~' || s[i] === '|') return s.slice(i, i + (s[i + 1] === '=' ? 2 : 1));
  if (s[i] === ':' && s[j] === ':') j++;
  while (isIdent(s[j])) j++;
  if (s[j] === '(') {
    const close = s.indexOf(')', j);
    j = close < 0 ? s.length : close + 1;
  }
  return s.slice(i, j);
}

/** One selector's text read into `{alts: [parts]}` where each alt is {rooted, parts: [{tag, classes, attrs, first, last, child}]}. */
export function parseSelector(text) {
  if (typeof text !== 'string' || !text.trim()) refuse('give a selector such as "p", ".call_heading" or "h2, h3".');
  if (text.length > SELECTOR_LIMITS.chars) refuse(`a selector is at most ${SELECTOR_LIMITS.chars} characters.`);
  const bad = (i, why) => refuse(`“${partAt(text, i)}” is not supported${why ? ` (${why})` : ''}; ${SUPPORTED}.`);
  const alts = [];
  let i = 0;
  const skipSpace = () => {
    while (isSpace(text[i])) i++;
  };
  const ident = (from) => {
    let j = from;
    while (isIdent(text[j])) j++;
    return j;
  };

  while (i <= text.length) {
    skipSpace();
    const alt = { rooted: false, parts: [] };
    if (text[i] === '>') {
      alt.rooted = true;
      i++;
      skipSpace();
    }
    let child = alt.rooted;
    for (;;) {
      // a compound: [tag | *] then .class, [attr…] and :first-child / :last-child, in any order
      const part = { tag: null, classes: [], attrs: [], first: false, last: false, child };
      const start = i;
      if (text[i] === '*') i++;
      else if (/[A-Za-z]/.test(text[i] ?? '')) {
        const j = ident(i);
        part.tag = text.slice(i, j).toLowerCase();
        i = j;
      }
      for (;;) {
        const c = text[i];
        if (c === '.') {
          const j = ident(i + 1);
          if (j === i + 1 || /[0-9]/.test(text[i + 1])) bad(i, 'a class name follows the dot');
          part.classes.push(text.slice(i + 1, j));
          i = j;
        } else if (c === '[') {
          i++;
          skipSpace();
          const nameEnd = ident(i);
          if (nameEnd === i) bad(i - 1, 'an attribute name goes inside the brackets');
          const name = text.slice(i, nameEnd).toLowerCase();
          i = nameEnd;
          skipSpace();
          let op = null;
          let value = '';
          if (text[i] === ']') {
            // present
          } else {
            const two = text.slice(i, i + 2);
            if (text[i] === '=') {
              op = '=';
              i++;
            } else if (['~=', '^=', '$=', '*='].includes(two)) {
              op = two;
              i += 2;
            } else bad(i, text[i] === '|' ? 'the |= test is not available' : 'use =, ~=, ^=, $= or *=');
            skipSpace();
            if (text[i] === '"' || text[i] === "'") {
              const q = text[i];
              const end = text.indexOf(q, i + 1);
              if (end < 0) refuse(`the attribute test in “${text.slice(start, Math.min(text.length, i + 12))}” has a quote that is never closed.`);
              value = text.slice(i + 1, end);
              i = end + 1;
            } else {
              const from = i;
              while (i < text.length && !isSpace(text[i]) && text[i] !== ']') i++;
              value = text.slice(from, i);
              if (!value) bad(from - 1, 'a value follows the operator');
            }
            skipSpace();
            if (text[i] !== ']') {
              // a flag such as `i` after the value, or something that is not part of an attribute test
              bad(i, text[i] === undefined ? 'the bracket is never closed' : 'only a name, an operator and a value go inside the brackets');
            }
          }
          i++; // the ]
          part.attrs.push({ name, op, value });
        } else if (c === ':') {
          const j = ident(i + 1);
          const word = text.slice(i + 1, j);
          if (text[j] === '(' || (word !== 'first-child' && word !== 'last-child')) bad(i);
          if (word === 'first-child') part.first = true;
          else part.last = true;
          i = j;
        } else break;
      }
      if (i === start) {
        const c = text[i];
        if (c === undefined || c === ',') refuse(`there is nothing in “${text.slice(Math.max(0, i - 12), i + 1).trim()}” where a tag, .class or [attr] is needed.`);
        bad(i, c === '#' ? 'select by a class, a tag or an attribute: [id=…]' : undefined);
      }
      alt.parts.push(part);
      // what follows: a combinator, a comma, or the end
      const hadSpace = isSpace(text[i]);
      skipSpace();
      if (i >= text.length || text[i] === ',') break;
      if (text[i] === '>') {
        i++;
        skipSpace();
        child = true;
        if (i >= text.length || text[i] === ',') refuse(`the > in “${text.trim()}” has nothing after it.`);
      } else if (text[i] === '+' || text[i] === '~') bad(i, 'siblings are not matched');
      else if (hadSpace) child = false;
      else bad(i);
    }
    alts.push(alt);
    if (i >= text.length) break;
    i++; // the comma
    skipSpace();
    if (i >= text.length) refuse('there is nothing after the last comma.');
  }
  if (alts.length > SELECTOR_LIMITS.alternatives) refuse(`at most ${SELECTOR_LIMITS.alternatives} alternatives (commas).`);
  return compile(alts);
}

/** The parts of every alternative laid out as bits of one number, in order: the two bit sets of the walk are numbers. */
function compile(alts) {
  const bits = [];
  let childMask = 0;
  let lastMask = 0;
  let startAny = 0;
  let startDirect = 0;
  for (const alt of alts) {
    alt.parts.forEach((part, k) => {
      const b = bits.length;
      if (b >= SELECTOR_LIMITS.parts) refuse(`a selector has at most ${SELECTOR_LIMITS.parts} parts in all.`);
      bits.push(part);
      if (part.child) childMask |= 1 << b;
      if (k === alt.parts.length - 1) lastMask |= 1 << b;
      if (k === 0) {
        if (alt.rooted) startDirect |= 1 << b;
        else startAny |= 1 << b;
      }
    });
  }
  return { bits, childMask, lastMask, startAny, startDirect };
}

const classList = (n) => {
  const c = n.attrs?.class;
  return c ? String(c).split(/\s+/) : [];
};

function partMatches(part, n, first, last) {
  if (part.tag && part.tag !== n.tag) return false;
  if (part.first && !first) return false;
  if (part.last && !last) return false;
  if (part.classes.length) {
    const have = classList(n);
    for (const c of part.classes) if (!have.includes(c)) return false;
  }
  for (const a of part.attrs) {
    const v = n.attrs?.[a.name];
    if (v === undefined) return false;
    if (a.op === null) continue;
    const s = String(v);
    if (a.op === '=' && s !== a.value) return false;
    if (a.op === '~=' && !(a.value && !/\s/.test(a.value) && s.split(/\s+/).includes(a.value))) return false;
    if (a.op === '^=' && !(a.value && s.startsWith(a.value))) return false;
    if (a.op === '$=' && !(a.value && s.endsWith(a.value))) return false;
    if (a.op === '*=' && !(a.value && s.includes(a.value))) return false;
  }
  return true;
}

/**
 * Walk the elements under `scope` (not `scope` itself, which is only a place a selector may start from) once, top down, calling `visit(node)` for each node that
 * matches `sel`. `visit` returns true to stop the whole walk, or 'skip' to not go into that node (the outermost
 * matches only). `skip` (a Set of tag names) are neither matched nor entered.
 */
export function walkMatches(scope, sel, visit, skip = null) {
  const { bits, childMask, lastMask, startAny, startDirect } = sel;
  const total = bits.length;
  const bitsOfFirstTag = new Map();
  for (let b = 0; b < total; b++) {
    const t = bits[b].tag ?? '*';
    bitsOfFirstTag.set(t, (bitsOfFirstTag.get(t) ?? 0) | (1 << b));
  }
  const anyTag = bitsOfFirstTag.get('*') ?? 0;
  let stopped = false;
  const go = (n, any, direct) => {
    const els = [];
    for (const c of n.children ?? []) if (c.tag) els.push(c);
    for (let i = 0; i < els.length && !stopped; i++) {
      const c = els[i];
      if (skip?.has(c.tag)) continue;
      // the parts that may match this node: after an ancestor (a space) or after the parent (a >)
      let eligible = ((any & ~childMask) | (direct & childMask)) & ((bitsOfFirstTag.get(c.tag) ?? 0) | anyTag);
      let matched = 0;
      let whole = false;
      while (eligible) {
        const low = eligible & -eligible;
        const b = 31 - Math.clz32(low);
        eligible ^= low;
        if (!partMatches(bits[b], c, i === 0, i === els.length - 1)) continue;
        matched |= low;
        if (lastMask & low) whole = true;
      }
      let nextAny = any;
      let nextDirect = 0;
      const next = (matched & ~lastMask) << 1;
      if (next) {
        nextAny |= next;
        nextDirect = next;
      }
      if (whole) {
        const r = visit(c);
        if (r === true) {
          stopped = true;
          return;
        }
        if (r === 'skip') continue;
      }
      if (c.children?.length) go(c, nextAny, nextDirect);
    }
  };
  // the scope itself is never a result, but it is the first level a selector may start from (".wp-block-button a"
  // read inside a .wp-block-button finds its links); what stands above the scope is not known
  let any = startAny;
  let direct = startDirect;
  let first = startAny & ~childMask;
  const own = [];
  for (let b = 0; first; b++, first >>>= 1) if (first & 1 && partMatches(bits[b], scope, false, false)) own.push(b);
  const next = own.reduce((m, b) => m | (lastMask & (1 << b) ? 0 : 1 << (b + 1)), 0);
  any |= next;
  direct = startDirect | next;
  go(scope, any, direct);
}

/** The first node under `scope` that matches, in document order, or null. */
export function firstMatch(scope, sel, skip = null) {
  let found = null;
  walkMatches(scope, sel, (n) => {
    found = n;
    return true;
  }, skip);
  return found;
}

/** Every node under `scope` that matches; `nested: false` leaves out one inside another match (the outermost only). */
export function allMatches(scope, sel, { skip = null, nested = false } = {}) {
  const out = [];
  walkMatches(scope, sel, (n) => {
    out.push(n);
    return nested ? undefined : 'skip';
  }, skip);
  return out;
}

/** The set of every node under `scope` that matches (nested ones too). */
export function matchSet(scope, sel, skip = null) {
  return new Set(allMatches(scope, sel, { skip, nested: true }));
}
