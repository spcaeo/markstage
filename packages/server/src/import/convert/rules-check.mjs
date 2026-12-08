// A converter rules file checked and made ready (docs/IMPORT.md "Rules reference"): its JSON read into compiled
// rules, with every selector, condition and source checked, throwing an Error that names the place
// ("rules.rules[2].props.text: …") when something is not as the file takes it. Pure. rules.mjs applies them.
import { COMPUTED, COUNTER_SCOPES, TOC_LEVELS, TOC_MAX } from './computed.mjs';
import { SelectorError, parseSelector } from './selector.mjs';
import { compileWhen } from './when.mjs';
import { checkLinks } from './links.mjs';

export const RULE_LIMITS = Object.freeze({ rules: 200, props: 40, depth: 3, bytes: 256 * 1024 });
export const FROM = new Set(['value', 'heading', 'text', 'markdown', 'html', 'list', 'link', 'links', 'image', 'images', 'attr', 'hasClass', 'qa', 'items', 'blocks', 'pick', ...COMPUTED]);
const COMPONENT = /^[A-Z][A-Za-z0-9]{0,62}(?:\.[A-Z][A-Za-z0-9]{0,62})?$/;
const PROP = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const SECTION = /^[A-Za-z][A-Za-z0-9_-]{0,62}$/;
const CLASS = /^-?[A-Za-z_*][\w*-]{0,99}$/;
const TAG = /^[a-z][a-z0-9]{0,15}$/;
const IMPORT = /^[^\s'"`;\\]{1,300}$/;
export const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

class RuleError extends Error {}
const fail = (where, words) => {
  throw new RuleError(`${where}: ${words}`);
};

/** A selector (convert/selector.mjs: tags, classes, attributes, inside and directly inside, commas), compiled. */
function selectorOf(s, where) {
  try {
    return parseSelector(s);
  } catch (e) {
    if (!(e instanceof SelectorError)) throw e;
    return fail(where, `in “${typeof s === 'string' ? s.slice(0, 80) : s}”, ${e.message}`);
  }
}

const whenOf = (raw, where) => compileWhen(raw, where, { selectorOf, fail });

/** A rule's variants: the first whose `when` holds changes the component (or section), adds to its props, or changes its children. */
function variantsOf(raw, where, kind) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || !raw.length || raw.length > 20) fail(`${where}.variants`, 'a list (at most 20) of {when, component?, props?, children?}: the first one whose `when` holds is used.');
  return raw.map((v, i) => {
    const at = `${where}.variants[${i}]`;
    if (!isObj(v) || v.when === undefined) fail(at, '{when: {has: "img"}, component?: "Name", props?: {name: source}}.');
    const allowed = kind === 'component' ? ['when', 'component', 'props', 'children'] : ['when', 'section', 'props'];
    const bad = Object.keys(v).find((k) => !allowed.includes(k));
    if (bad) fail(`${at}.${bad}`, `“${bad}” is not part of a variant of ${kind === 'component' ? 'a component' : 'a section'} rule (${allowed.join(', ')}).`);
    if (v[kind] !== undefined && (typeof v[kind] !== 'string' || !(kind === 'component' ? COMPONENT : SECTION).test(v[kind]))) fail(`${at}.${kind}`, kind === 'component' ? 'a component name such as "CtaBand".' : 'a section name such as "hero".');
    if (v.props !== undefined && !isObj(v.props)) fail(`${at}.props`, '{name: source}.');
    return { when: whenOf(v.when, `${at}.when`), [kind]: v[kind] ?? null, props: fieldsOf(v.props ?? {}, `${at}.props`, 0), children: v.children === undefined ? null : sourceOf(v.children, `${at}.children`, 0) };
  });
}

function sourceOf(raw, where, depth) {
  const s = typeof raw === 'string' ? { from: raw } : raw;
  if (!isObj(s)) fail(where, 'a source: a word such as "heading", or {from, select, …}.');
  const from = s.from ?? (Object.hasOwn(s, 'value') ? 'value' : null);
  if (!FROM.has(from)) fail(where, `“from” is one of ${[...FROM].join(', ')}.`);
  const out = { from, required: s.required === true };
  if (from === 'value') {
    if (!['string', 'number', 'boolean'].includes(typeof s.value)) fail(where, 'value is text, a number or true/false.');
    out.value = s.value;
  }
  if (s.select !== undefined) out.select = selectorOf(s.select, `${where}.select`);
  if (s.exclude !== undefined) out.exclude = selectorOf(s.exclude, `${where}.exclude`);
  if (from === 'attr') {
    if (typeof s.name !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(s.name)) fail(where, 'attr takes the attribute’s name ("data-n").');
    out.name = s.name;
  }
  if (from === 'hasClass') {
    if (typeof s.name !== 'string' || !/^-?[A-Za-z_][\w-]{0,99}$/.test(s.name)) fail(where, 'hasClass takes the class name ("recommended").');
    out.name = s.name;
  }
  if (from === 'qa') {
    if (s.question !== undefined) out.question = selectorOf(s.question, `${where}.question`);
    out.trimNumber = s.trimNumber === true;
  }
  if (from === 'pick') {
    if (!Array.isArray(s.cases) || !s.cases.length || s.cases.length > 20) fail(where, 'pick takes cases: [{when: {has: "img"}, value: "with-picture"}], at most 20.');
    const plainValue = (v) => ['string', 'number', 'boolean'].includes(typeof v);
    out.cases = s.cases.map((c, i) => {
      if (!isObj(c) || c.when === undefined || !plainValue(c.value)) fail(`${where}.cases[${i}]`, '{when: {...}, value: text, a number or true/false}.');
      return { when: whenOf(c.when, `${where}.cases[${i}].when`), value: c.value };
    });
    if (s.default !== undefined && !plainValue(s.default)) fail(`${where}.default`, 'text, a number or true/false.');
    out.default = s.default ?? null;
  }
  if (from === 'slug') {
    if (s.of !== undefined) {
      if (s.select !== undefined) fail(where, 'slug takes `select` (the element whose text it is) or `of` (another source), not both.');
      out.of = sourceOf(s.of, `${where}.of`, depth);
    }
    out.unique = s.unique !== false;
  }
  if (from === 'counter') {
    const scope = s.scope ?? (depth === 0 ? 'rule' : 'block');
    if (!COUNTER_SCOPES.includes(scope)) fail(where, `counter scope is one of ${COUNTER_SCOPES.join(', ')}.`);
    for (const k of ['start', 'step']) if (s[k] !== undefined && !Number.isSafeInteger(s[k])) fail(where, `counter ${k} is a whole number.`);
    if (s.step === 0) fail(where, 'counter step cannot be 0.');
    if (s.name !== undefined && (typeof s.name !== 'string' || !PROP.test(s.name))) fail(where, 'counter name is letters, digits and _ (counters of scope "page" with the same name share their count).');
    Object.assign(out, { scope, start: s.start ?? 1, step: s.step ?? 1, name: s.name ?? 'page', key: where });
  }
  if (from === 'toc') {
    if (depth > 0) fail(where, 'toc goes in a rule’s props, not inside items.');
    const levels = s.levels ?? TOC_LEVELS;
    if (!Array.isArray(levels) || !levels.length || levels.some((l) => !Number.isInteger(l) || l < 1 || l > 6)) fail(where, 'toc levels is a list of heading levels, [2, 3].');
    for (const k of ['nested', 'href']) if (s[k] !== undefined && typeof s[k] !== 'boolean') fail(where, `toc ${k} is true or false.`);
    if (s.max !== undefined && (!Number.isInteger(s.max) || s.max < 1 || s.max > 1000)) fail(where, 'toc max is a whole number from 1 to 1000 (200 when not given).');
    Object.assign(out, { levels, nested: s.nested === true, href: s.href === true, max: s.max ?? TOC_MAX });
    if (out.required) fail(where, 'toc cannot be required (the headings are known only when the whole page is read).');
  }
  if (from === 'items') {
    if (depth >= RULE_LIMITS.depth) fail(where, `items go at most ${RULE_LIMITS.depth} deep.`);
    if (!isObj(s.fields) || !Object.keys(s.fields).length) fail(where, 'items need fields: {title: "heading", text: "text"}.');
    out.fields = fieldsOf(s.fields, `${where}.fields`, depth + 1);
  }
  return out;
}

function fieldsOf(obj, where, depth) {
  const entries = Object.entries(obj);
  if (entries.length > RULE_LIMITS.props) fail(where, `at most ${RULE_LIMITS.props} props.`);
  return entries.map(([k, v]) => {
    if (!PROP.test(k)) fail(`${where}.${k}`, 'a prop name is letters, digits and _.');
    return [k, sourceOf(v, `${where}.${k}`, depth)];
  });
}

function matchOf(m, where) {
  const o = typeof m === 'string' || Array.isArray(m) ? { class: m } : m;
  if (!isObj(o)) fail(where, 'match is a class name, a list of them (all needed), or {class, tag} or {selector}.');
  if (o.selector !== undefined) {
    // any selector (convert/selector.mjs), matched on the old page as it was read, before anything is changed
    if (o.class !== undefined || o.tag !== undefined) fail(where, 'match.selector stands alone: put the tag and classes in the selector (“section.hero”).');
    return { classes: [], tests: [], tag: null, selector: selectorOf(o.selector, `${where}.selector`), label: String(o.selector).trim() };
  }
  const classes = Array.isArray(o.class) ? o.class : [o.class];
  if (!classes.length || classes.some((c) => typeof c !== 'string' || !CLASS.test(c))) fail(where, 'match.class is a class name (or a list of them, all needed).');
  if (o.tag !== undefined && (typeof o.tag !== 'string' || !TAG.test(o.tag))) fail(where, 'match.tag is a tag name such as "div".');
  // a class with * matches any class of that shape ("t3-*-awards"); the rest are compared as they are
  const tests = classes.map((c) => (c.includes('*') ? (have) => globMatch(c, have) : c));
  return { classes, tests, tag: o.tag ?? null, label: classes.join('.') };
}

/** A class against a pattern with * (any letters, digits, _ and -): one pass, at most pattern x text steps, no backing up beyond that. */
function globMatch(pattern, text) {
  let p = 0;
  let i = 0;
  let star = -1;
  let from = 0;
  while (i < text.length) {
    if (p < pattern.length && pattern[p] === '*') {
      star = p++;
      from = i;
    } else if (p < pattern.length && pattern[p] === text[i]) {
      p++;
      i++;
    } else if (star >= 0 && /[\w-]/.test(text[from])) {
      i = ++from;
      p = star + 1;
    } else return false;
  }
  while (pattern[p] === '*') p++;
  return p === pattern.length;
}

/**
 * A rules file's JSON checked and made ready: {rules, components, report}. Throws an Error naming the place
 * ("rules[2].props.text: …") when something is not as the file takes it.
 */
export function checkRules(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  let v = raw;
  if (typeof raw === 'string' || Buffer.isBuffer(raw)) {
    if (String(raw).length > RULE_LIMITS.bytes) fail('rules', 'the file is over 256 KB.');
    try {
      v = JSON.parse(String(raw));
    } catch {
      fail('rules', 'the file is not JSON.');
    }
  }
  if (!isObj(v)) fail('rules', 'an object: {rules: [...], components?, report?, links?}.');
  // a file may hold only link rules (docs/IMPORT.md "Link rules")
  const list = v.rules === undefined && v.links !== undefined ? [] : v.rules;
  if (!Array.isArray(list) || list.length > RULE_LIMITS.rules) fail('rules.rules', `a list of at most ${RULE_LIMITS.rules} rules.`);
  const components = {};
  if (v.components !== undefined) {
    if (!isObj(v.components)) fail('rules.components', '{Name: {import: "path"}}.');
    for (const [name, c] of Object.entries(v.components)) {
      if (!COMPONENT.test(name)) fail(`rules.components.${name}`, 'a component name starts with a capital letter.');
      if (!isObj(c) || (c.import !== undefined && (typeof c.import !== 'string' || !IMPORT.test(c.import)))) fail(`rules.components.${name}`, '{import: "path"}, a path with no spaces or quotes.');
      components[name] = { import: c.import ?? null };
    }
  }
  let rest = null;
  if (v.sections !== undefined) {
    const r = v.sections?.rest;
    if (!isObj(v.sections) || (r !== undefined && !isObj(r))) fail('rules.sections', '{rest: {section: "prose", field: "html", format: "html"}}.');
    if (r) {
      if (typeof r.section !== 'string' || !SECTION.test(r.section)) fail('rules.sections.rest.section', 'the name of the section the text between sections goes in ("prose").');
      if (typeof r.field !== 'string' || !PROP.test(r.field)) fail('rules.sections.rest.field', 'the key that holds the text in that section ("html").');
      if (r.format !== undefined && !['markdown', 'html'].includes(r.format)) fail('rules.sections.rest.format', '"markdown" or "html".');
      rest = { section: r.section, field: r.field, format: r.format ?? 'markdown' };
    }
  }
  const report = v.report === undefined ? [] : v.report;
  if (!Array.isArray(report) || report.length > 50 || report.some((p) => typeof p !== 'string' || !/^[A-Za-z_][\w-]{0,40}$/.test(p))) fail('rules.report', 'a list of class prefixes such as "soa-".');
  const made = list.map((r, i) => {
    const rule = ruleOf(r, i);
    if (r.when !== undefined) rule.when = whenOf(r.when, `rules.rules[${i}].when`);
    return rule;
  });
  function ruleOf(r, i) {
    const where = `rules.rules[${i}]`;
    if (!isObj(r)) fail(where, '{match, component, props}.');
    if (r.drop === true) return { match: matchOf(r.match, `${where}.match`), drop: true };
    if (r.keep === true) return { match: matchOf(r.match, `${where}.match`), keep: true };
    if (r.section !== undefined) {
      if (r.component !== undefined) fail(where, 'a rule is a component (an MDX collection) or a section (a JSON one), not both.');
      if (typeof r.section !== 'string' || !SECTION.test(r.section)) fail(`${where}.section`, 'a section name such as "hero".');
      if (r.props !== undefined && !isObj(r.props)) fail(`${where}.props`, '{name: source}.');
      if (r.children !== undefined) fail(`${where}.children`, 'a section has no children: put its words in a prop ({from: "markdown"} or {from: "html"}).');
      return { match: matchOf(r.match, `${where}.match`), section: r.section, props: fieldsOf(r.props ?? {}, `${where}.props`, 0), children: null, wordsFrom: r.wordsFrom ?? null, variants: variantsOf(r.variants, where, 'section') };
    }
    if (typeof r.component !== 'string' || !COMPONENT.test(r.component)) fail(`${where}.component`, 'a component name such as "CtaBand" (or section: "hero", or drop: true).');
    if (r.props !== undefined && !isObj(r.props)) fail(`${where}.props`, '{name: source}.');
    if (r.wordsFrom !== undefined && (typeof r.wordsFrom !== 'string' || r.wordsFrom.length > 200)) fail(`${where}.wordsFrom`, 'the data file the component takes its words from.');
    return {
      match: matchOf(r.match, `${where}.match`),
      component: r.component,
      props: fieldsOf(r.props ?? {}, `${where}.props`, 0),
      children: r.children === undefined ? null : sourceOf(r.children, `${where}.children`, 0),
      wordsFrom: r.wordsFrom ?? null,
      variants: variantsOf(r.variants, where, 'component'),
    };
  }
  const rules = made.map((r, id) => ({ ...r, id }));
  const links = v.links === undefined ? null : checkLinks(v.links, fail);
  return { rules, components, report, sections: rest ? { rest } : null, links };
}

export const isRuleError = (e) => e instanceof RuleError;
