// A site's converter rules (docs/IMPORT.md "Converter rules"): old HTML patterns, found by a class name on a wrapper,
// written as MDX components with props taken from inside them (headings, text, lists, links, pictures, question and
// answer pairs, repeated cards). Used by convert/html.mjs for an MDX collection; a pattern with no rule keeps the
// importer's usual behaviour (clean Markdown, or an import note). Pure.
//
// rules = {
//   components: {CtaBand: {import: '../../components/blocks/CtaBand.astro'}},   optional: an import line per component
//   sections: {rest: {section: 'prose', field: 'html', format: 'html'}},   optional: for a JSON collection, what the text
//             between the sections is (a section of its own; `format` 'markdown' or 'html')
//   report: ['soa-', 't3-'],                    optional: a wrapper with a class of this prefix and no rule is noted
//   rules: [{match: 'callout_box' | ['a', 'b'] | {class: 'a' | ['a', 'b'], tag?: 'div'}, component: 'CtaBand',
//            props: {heading: 'heading', text: {from: 'text', select: 'p'}, action: {from: 'link', required: true}},
//            children?: {from: 'markdown', exclude: 'h2'}, wordsFrom?: 'data/ratings.json'},
//           {match: 'soa-progress', drop: true},
//           {match: 'hero_wrap', section: 'hero', props: {heading: 'heading', image: 'image'}}],   a JSON page's section
// }
// A rule with `section` instead of `component` is for a JSON collection (a page made of `sections: [{discriminant,
// value}]`): each wrapper it matches becomes the section `{discriminant: <section>, value: <its props>}`, in the order
// the wrappers stand in the old page, and the text between them one section of the `sections.rest` kind. Component
// rules are for MDX collections, section rules for JSON ones; drop and keep rules serve both.
// The first rule that matches a wrapper (all its classes; a * in a class stands for any letters: "t3-*-awards") and
// finds what it requires is used. `drop: true` leaves the wrapper out (noted when it had words); `keep: true` says
// plain Markdown is right for it (no component, no note). The children's
// Markdown may hold components of other rules; props never do. A component's props keep the old block's words; any
// words of the block no prop or child holds are noted, unless `wordsFrom` says the component takes them from a data
// file of the site.
// A prop's source, by `from` (a string alone is the `from`):
//   value     a fixed value (`value`)                 heading   the text of the first heading (or `select`)
//   text      the text of the first match (`select`, default p)
//   markdown  the Markdown of the first match (or of the wrapper), without `exclude`
//   html      the same as clean HTML (links, pictures and text only; nothing that runs)
//   list      the Markdown of every match (`select`, default li), as a list of texts
//   link / links    {href, text} of the first / every link      image / images   {src, alt} of the first / every picture
//             (with `select`: the links or pictures in what it matches, or the matches themselves)
//   attr      the attribute `name` of the first match (or of the wrapper)
//   hasClass  true when the first match (or the wrapper) has the class `name`, else false
//   qa        [{question, answer}]: from <details><summary> (the answer is what follows the question up to the next one),
//             or with `question: 'h3'` from each such heading and what follows it; `trimNumber` takes "1. " off
//   items     a list of objects, one per match of `select` (default li), each with its own `fields` (sources again)
//   blocks    the inside (or every match of `select`) converted: [{component, props, children?} | {markdown}], other rules
//             applied, data only (docs/IMPORT.md "Nested components in props")
// `required: true` on a source: when it finds nothing the rule is not used for that wrapper (noted), and the next
// matching rule (or the usual conversion) takes it.

import { LATER, createPage, restore, snapshot, tocOf } from './computed.mjs';
import { HEAD_SEL, NUMBERED, find, reader, words } from './rules-read.mjs';
import { RULE_LIMITS, checkRules, isObj, isRuleError } from './rules-check.mjs';
import { SKIPPED, classesOf, kids, plain, textIn } from './tree.mjs';
import { holds } from './when.mjs';
import { walkMatches } from './selector.mjs';

export { RULE_LIMITS, checkRules, isRuleError };

const attrString = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A component as MDX: literal props as they can be edited (text, numbers, on/off), the rest as JSON expressions. */
export function componentMdx(name, props, children) {
  const attrs = Object.entries(props).map(([k, v]) => {
    if (v === true) return k;
    if (v === false || typeof v === 'number') return `${k}={${JSON.stringify(v)}}`;
    if (typeof v === 'string' && !/[\n\r\u2028\u2029]/.test(v)) return `${k}="${attrString(v)}"`;
    return `${k}={${JSON.stringify(v)}}`;
  });
  const open = `<${name}${attrs.length ? ` ${attrs.join(' ')}` : ''}`;
  if (!children || !children.trim()) return `${open} />`;
  return `${open}>\n\n${children.trim()}\n\n</${name}>`;
}

/**
 * The transform convert/html.mjs runs over the tree: each wrapper a rule matches becomes a marker paragraph whose MDX
 * is in `pieces`. `opts`: {md, image, link, href, src, note, used (Map name -> count made), inFile (Map name -> count
 * written in the file, for its import lines), marker(n)}.
 */
export function rulesTransform(rawCompiled, opts) {
  const { note, pieces, used, inFile = used, marker, mode = 'mdx' } = opts;
  const page = createPage();
  // `block` and `ruleInside` are the rules' own, given to the reader (the `blocks` source) once they exist
  const r = reader({ ...opts, page, block: (n) => convertBlock(n), ruleInside: (n) => ruleInside(n) });
  // component rules are for MDX collections, section rules for JSON ones; drop and keep rules serve both
  const compiled = { ...rawCompiled, rules: rawCompiled.rules.filter((x) => x.drop || x.keep || (mode === 'sections' ? x.section : x.component)) };
  // a wrapper with a reported prefix and no rule is noted once, not each wrapper inside it
  const quiet = new WeakSet();
  const hush = (n) => {
    quiet.add(n);
    for (const c of kids(n)) hush(c);
  };
  // a rule's `when` is judged once for each element (the answer does not change while the page is read)
  const judged = new WeakMap();
  const gate = (rule, n) => {
    let seen = judged.get(n);
    if (!seen) judged.set(n, (seen = new Map()));
    if (!seen.has(rule.id)) seen.set(rule.id, holds(rule.when, n));
    return seen.get(rule.id);
  };
  const fits = (rule, n, cls = classesOf(n)) => (rule.match.selector ? Boolean(n.ruleHits?.includes(rule.id)) : !rule.match.tag || rule.match.tag === n.tag) && rule.match.tests.every((t) => (typeof t === 'string' ? cls.includes(t) : cls.some((c) => t(c)))) && (!rule.when || gate(rule, n));
  const ruleInside = (n) => kids(n).some((c) => compiled.rules.some((rule) => !rule.keep && fits(rule, c)) || ruleInside(c));
  // inside a component's children the component accounts for what is there: nothing more is reported
  let inChildren = 0;

  /**
   * One rule tried on one wrapper: {status: 'keep' | 'drop' | 'skip' (found nothing it requires: the next rule is
   * tried) | 'made', rule, made, name, props, children, later}. `nested`: the wrapper is read for a `blocks` prop, so its
   * children are plain Markdown (no markers) and a table of contents has no page to wait for.
   */
  function attempt(base, node, nested) {
    // the first variant whose condition holds changes what the rule makes (docs/IMPORT.md "Variants")
    const variant = base.variants?.find((v) => holds(v.when, node));
    const rule = variant ? withVariant(base, variant) : base;
    const name = rule.match.label;
    const made = rule.section ?? rule.component;
    if (rule.keep) return { status: 'keep' };
    if (rule.drop) {
      const said = plain(node).trim();
      if (words(said)) note('rule', `The old block “${name}” was left out by the converter rules (it said: “${said.length > 120 ? `${said.slice(0, 117)}…` : said}”).`);
      return { status: 'drop' };
    }
    const counted = snapshot(page);
    const { value: props, missing, later } = r.objectOf(rule.props, node);
    let children = '';
    if (rule.children) {
      inChildren++;
      try {
        children = String(r.read(rule.children, node, !nested) ?? '');
      } finally {
        inChildren--;
      }
    }
    if (missing || (rule.children?.required && !children.trim())) {
      restore(page, counted);
      note('rule', `The rule for “${name}” (${made}) was not used: it found no ${missing ?? 'children'}. That part came in as Markdown.`);
      return { status: 'skip' };
    }
    // words of the old block that no prop holds are listed, so nothing is lost without a note
    const values = (v) => (isObj(v) ? Object.values(v).map(values).join(' ') : Array.isArray(v) ? v.map(values).join(' ') : String(v));
    const kept = words(`${values(props)} ${children}`);
    const lost = [];
    // a part another rule handles (a component of its own, a part left out) is that rule's to account for
    const walk = (n, top = false) => {
      if (n.text !== undefined) {
        const w = words(n.text.replace(NUMBERED, ''));
        if (w.length > 2 && !kept.includes(w)) lost.push(n.text.trim());
        return;
      }
      if (SKIPPED.has(n.tag) || (!top && compiled.rules.some((x) => x.id !== rule.id && !x.keep && fits(x, n)))) return;
      for (const c of n.children ?? []) walk(c);
    };
    // a block with a table of contents makes it again from the page's headings: its old list is not lost words
    if (!rule.wordsFrom && !later.length) walk(node, true);
    if (lost.length) {
      const said = lost.join(' ').replace(/\s+/g, ' ');
      note('rule', `${made} (from “${name}”) did not keep some of the old words: “${said.length > 160 ? `${said.slice(0, 157)}…` : said}”. Check it.`);
    }
    if (nested && later.length) {
      for (const [k] of later) delete props[k];
      note('rule', `The table of contents in “${name}” (${made}) was left out: it is read inside a list of converted blocks, which has no page to read headings from.`);
    }
    used.set(made, (used.get(made) ?? 0) + 1);
    return { status: 'made', rule, made, name, props, children, later: nested ? [] : later };
  }

  /** What the rules make of an element read for a `blocks` prop: {item} | {drop: true} | {keep: true} | null (no rule). */
  function convertBlock(node) {
    if (!node.tag) return null;
    const cls = classesOf(node);
    if (!cls.length && !node.ruleHits) return null;
    for (const base of compiled.rules) {
      if (!fits(base, node, cls)) continue;
      const res = attempt(base, node, true);
      if (res.status === 'skip') continue;
      if (res.status === 'drop') return { drop: true };
      if (res.status === 'keep') return { keep: true };
      const inside = res.children.trim();
      return { item: res.rule.section ? { discriminant: res.made, value: res.props } : { component: res.made, props: res.props, ...(inside ? { children: inside } : {}) } };
    }
    return null;
  }

  const transform = (node) => {
    if (!node.tag) return undefined;
    const cls = classesOf(node);
    if (!cls.length && !node.ruleHits) return undefined;
    for (const base of compiled.rules) {
      if (!fits(base, node, cls)) continue;
      const res = attempt(base, node, false);
      if (res.status === 'skip') continue;
      if (res.status === 'keep') {
        hush(node);
        return undefined;
      }
      if (res.status === 'drop') return null;
      const { rule, made, name, props, children, later } = res;
      inFile.set(made, (inFile.get(made) ?? 0) + 1);
      const piece = (value) => (rule.section ? { section: rule.section, value } : componentMdx(rule.component, value, children));
      // a table of contents waits for the page's headings: its piece is made when the whole page is written
      const toc = (headings, s) => tocOf(headings, s, (more) => note('rule', `The table of contents of “${name}” was cut at ${s.max} headings (${more} more were left out).`));
      pieces.push(later.length ? { lazy: (headings) => piece(Object.fromEntries(Object.entries(props).map(([k, v]) => [k, v === LATER ? toc(headings, later.find(([n]) => n === k)[1]) : v]))) } : piece(props));
      return { tag: 'p', attrs: {}, children: [{ text: marker(pieces.length - 1) }] };
    }
    const prefixed = compiled.report.length && !quiet.has(node) && !inChildren ? cls.find((c) => compiled.report.some((p) => c.startsWith(p))) : null;
    if (prefixed && !ruleInside(node)) {
      const h = textIn(find(node, HEAD_SEL)) || textIn(node);
      const what = h ? ` (“${h.length > 60 ? `${h.slice(0, 57)}…` : h}”)` : '';
      note('rule', `The old block “${prefixed}”${what} has no converter rule, so it came in as plain Markdown.`);
      hush(node);
    }
    return undefined;
  };
  // rules that match by selector are judged on the page as it was read, before anything is changed: each match is
  // marked on its element (the ids of the rules that match it) in one pass per selector rule
  transform.mark = (root) => {
    for (const rule of compiled.rules) if (rule.match.selector) walkMatches(root, rule.match.selector, (n) => void (n.ruleHits ??= []).push(rule.id));
  };
  return transform;
}

/** A rule with one of its variants put on: its component or section, its props added to or replacing the rule's, its children. */
function withVariant(rule, variant) {
  const props = new Map(rule.props);
  for (const [k, v] of variant.props) props.set(k, v);
  return { ...rule, component: variant.component ?? rule.component, section: variant.section ?? rule.section, props: [...props], children: variant.children ?? rule.children };
}

/** The import lines for the components a text uses (those the rules file gives a path for). */
export function importsOf(compiled, used) {
  return [...used.keys()]
    .filter((n) => compiled.components[n]?.import)
    .sort()
    .map((n) => `import ${n.split('.')[0]} from '${compiled.components[n].import}';`)
    .filter((l, i, a) => a.indexOf(l) === i);
}
