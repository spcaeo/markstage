// Conditions of a converter rule (docs/IMPORT.md "Rules reference", "Variants: a rule that looks inside"): a rule, a
// variant of it, or a `pick` prop is used only when what is inside the old block says so. Declarative and data only:
//
//   when: { has: 'img' }                              the block holds a match of the selector
//   when: { lacks: '.btn' }                           ... holds none
//   when: { class: 'is-style-outline' }               the block has the class (a list: all of them)
//   when: { text: { startsWith: 'Note:' } }           its text starts with / endsWith / contains / equals
//   when: { text: { in: '.title', contains: 'new', ignoreCase: true } }    the text of the first match of `in`
//   when: { attr: { name: 'data-kind', equals: 'wide' } }     an attribute of the block (the same tests as text)
//   when: { count: { select: 'li', min: 3, max: 8 } }          how many matches
//   when: [ {…}, {…} ]                                 any one of these (a list is "or")
// Several keys in one object must all hold ("and"). No regular expression is taken: a file can never make a page slow to read.
import { allMatches, firstMatch } from './selector.mjs';
import { SKIPPED, classesOf, textIn } from './tree.mjs';

const KEYS = ['has', 'lacks', 'class', 'text', 'attr', 'count'];
const TESTS = ['equals', 'startsWith', 'endsWith', 'contains'];
const MAX_TEXT = 200;
const MAX_ALTS = 10;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** `raw` (one condition or a list) checked and ready; `ctx` = {selectorOf(text, where), fail(where, words)}. */
export function compileWhen(raw, where, { selectorOf, fail }) {
  const list = Array.isArray(raw) ? raw : [raw];
  if (!list.length || list.length > MAX_ALTS) fail(where, `a condition, or a list of at most ${MAX_ALTS} (any one of them).`);
  const alts = list.map((c, i) => {
    const at = Array.isArray(raw) ? `${where}[${i}]` : where;
    if (!isObj(c) || !Object.keys(c).length) fail(at, `a condition such as {has: "img"}; its keys are ${KEYS.join(', ')}.`);
    const bad = Object.keys(c).find((k) => !KEYS.includes(k));
    if (bad) fail(`${at}.${bad}`, `“${bad}” is not a condition; they are ${KEYS.join(', ')}.`);
    const out = {};
    if (c.has !== undefined) out.has = selectorOf(c.has, `${at}.has`);
    if (c.lacks !== undefined) out.lacks = selectorOf(c.lacks, `${at}.lacks`);
    if (c.class !== undefined) {
      const names = Array.isArray(c.class) ? c.class : [c.class];
      if (!names.length || names.some((n) => typeof n !== 'string' || !/^-?[A-Za-z_][\w-]{0,99}$/.test(n))) fail(`${at}.class`, 'a class name, or a list of them (all needed).');
      out.class = names;
    }
    const test = (v, w, withIn) => {
      if (!isObj(v)) fail(w, `{${TESTS.join(' | ')}: "words"${withIn ? ', in?: ".selector"' : ''}, ignoreCase?: true}.`);
      const modes = TESTS.filter((k) => v[k] !== undefined);
      if (modes.length !== 1) fail(w, `exactly one of ${TESTS.join(', ')}.`);
      const value = v[modes[0]];
      if (typeof value !== 'string' || !value || value.length > MAX_TEXT) fail(`${w}.${modes[0]}`, `words, at most ${MAX_TEXT} characters (not a pattern).`);
      const unknown = Object.keys(v).find((k) => ![...TESTS, 'ignoreCase', ...(withIn ? ['in'] : [])].includes(k));
      if (unknown) fail(`${w}.${unknown}`, `“${unknown}” is not part of this test.`);
      if (v.ignoreCase !== undefined && typeof v.ignoreCase !== 'boolean') fail(`${w}.ignoreCase`, 'true or false.');
      const ic = v.ignoreCase === true;
      return { mode: modes[0], value: ic ? value.toLowerCase() : value, ic, in: withIn && v.in !== undefined ? selectorOf(v.in, `${w}.in`) : null };
    };
    if (c.text !== undefined) out.text = test(c.text, `${at}.text`, true);
    if (c.attr !== undefined) {
      if (!isObj(c.attr) || typeof c.attr.name !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(c.attr.name)) fail(`${at}.attr`, '{name: "data-kind", equals: "wide"}: the attribute’s name, and one test.');
      const { name, ...rest } = c.attr;
      out.attr = { name, ...test(rest, `${at}.attr`, false) };
    }
    if (c.count !== undefined) {
      const n = c.count;
      if (!isObj(n) || n.select === undefined) fail(`${at}.count`, '{select: "li", min?: 3, max?: 8}.');
      for (const k of ['min', 'max']) if (n[k] !== undefined && (!Number.isInteger(n[k]) || n[k] < 0)) fail(`${at}.count.${k}`, 'a whole number, 0 or more.');
      if (n.min === undefined && n.max === undefined) fail(`${at}.count`, 'give min, max or both.');
      out.count = { select: selectorOf(n.select, `${at}.count.select`), min: n.min ?? 0, max: n.max ?? Infinity };
    }
    return out;
  });
  return alts;
}

const said = (t, text) => {
  const have = t.ic ? text.toLowerCase() : text;
  if (t.mode === 'equals') return have === t.value;
  if (t.mode === 'startsWith') return have.startsWith(t.value);
  if (t.mode === 'endsWith') return have.endsWith(t.value);
  return have.includes(t.value);
};

/** Whether a compiled condition holds for the element `el` (the old block, or an item of it). */
export function holds(when, el) {
  return when.some((c) => {
    if (c.has && !firstMatch(el, c.has, SKIPPED)) return false;
    if (c.lacks && firstMatch(el, c.lacks, SKIPPED)) return false;
    if (c.class) {
      const have = classesOf(el);
      if (!c.class.every((n) => have.includes(n))) return false;
    }
    if (c.text) {
      const at = c.text.in ? firstMatch(el, c.text.in, SKIPPED) : el;
      if (!at || !said(c.text, textIn(at))) return false;
    }
    if (c.attr) {
      const v = el.attrs?.[c.attr.name];
      if (v === undefined || !said(c.attr, String(v).trim())) return false;
    }
    if (c.count) {
      const n = allMatches(el, c.count.select, { skip: SKIPPED }).length;
      if (n < c.count.min || n > c.count.max) return false;
    }
    return true;
  });
}
