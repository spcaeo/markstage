// FAQ items held by components in an MDX entry (docs/HEAD-KIT.md "An FAQ in MDX"). A collection's `faq` names the
// components that hold them and the props they are read from:
//
//   faq: { component: 'Faq', items: 'items', question: 'q', answer: 'a' }         one kind of component
//   faq: [{ component: 'Faq' }, { component: 'Accordion', items: 'rows' }]         several (the defaults are items,
//                                                                                   question and answer)
//
// The items are read from the entry's MDX at build time, as data (`items={[{ q: 'Why?', a: 'Because.' }]}`, the reader
// of markdown/mdx.mjs). A list that is code (`items={faqs}`, a spread, a call) cannot be read and is left out. A
// component that says `structuredData={false}` (the key `offKey` names) is left out too. The answer's Markdown becomes
// plain text. Pure: no disk, no Astro.
import { mdxParser, propsOf } from './markdown/mdx.mjs';
import { markdownText } from './markdown/plain.mjs';
import { htmlText } from './html-text.mjs';
import { valueAt } from './seo-schema.mjs';

const COMPONENT = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const KEY = /^[A-Za-z_$][\w$-]*(?:\.[A-Za-z_$][\w$-]*)*$/;

/** A collection's `faq` checked: a list of {component, items, question, answer}, or null when it has none. */
export function faqConfigOf(c, fail) {
  const raw = c.faq;
  if (raw === undefined || raw === null) return null;
  const where = `collection "${c.id}" faq`;
  if (c.format !== 'mdx') fail(`${where}: components are read from MDX, and this collection is "${c.format}". Set format: 'mdx', or for a JSON page use a faq section.`);
  const list = Array.isArray(raw) ? raw : [raw];
  if (!list.length) fail(`${where}: name at least one component, such as { component: 'Faq' }.`);
  const seen = new Set();
  return list.map((r, i) => {
    const at = Array.isArray(raw) ? `${where}[${i}]` : where;
    if (!r || typeof r !== 'object' || Array.isArray(r)) fail(`${at}: must be an object such as { component: 'Faq', items: 'items', question: 'q', answer: 'a' }.`);
    if (typeof r.component !== 'string' || !COMPONENT.test(r.component)) fail(`${at}: component must be the name the component has in the MDX, such as "Faq": ${JSON.stringify(r.component)}.`);
    if (seen.has(r.component)) fail(`${at}: "${r.component}" is named twice.`);
    seen.add(r.component);
    const out = { component: r.component };
    for (const [k, d] of [['items', 'items'], ['question', 'question'], ['answer', 'answer']]) {
      const v = r[k] ?? d;
      if (typeof v !== 'string' || !KEY.test(v)) fail(`${at}: ${k} must be a key such as "${d}": ${JSON.stringify(r[k])}.`);
      out[k] = v;
    }
    for (const k of Object.keys(r)) if (!(k in out)) fail(`${at}: "${k}" is not a setting of faq (component, items, question, answer).`);
    return out;
  });
}

// every JSX element of the tree named in `names`, in document order (also inside other components)
function elementsNamed(node, names, out = []) {
  if ((node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') && names.has(node.name)) out.push(node);
  for (const child of node.children ?? []) elementsNamed(child, names, out);
  return out;
}

/** The question or answer a value stands for: a string as plain text (Markdown and HTML tags removed), a number as itself. */
const plain = (v) => (typeof v === 'string' ? htmlText(markdownText(v)) : typeof v === 'number' ? String(v) : '');

/**
 * The FAQ items the `rules` (faqConfigOf) find in `source` (an MDX body without its front matter): [{question, answer}],
 * in the order written, and `components` how many matching components were seen (one that is off, or unreadable, counts).
 * An item with no question or no answer is left out. Throws what the MDX reader throws for a body it cannot read.
 * @param {string} source
 * @param {{component: string, items: string, question: string, answer: string}[]} rules
 * @param {{ offKey?: string }} [opts] `offKey`: a component with this prop set to false is left out (default structuredData)
 */
export function faqFromMdx(source, rules, { offKey = 'structuredData' } = {}) {
  const byName = new Map((rules ?? []).map((r) => [r.component, r]));
  if (!byName.size || !String(source ?? '').trim()) return { items: [], components: 0 };
  const tree = mdxParser.parse(String(source));
  const found = elementsNamed(tree, new Set(byName.keys()));
  const items = [];
  for (const el of found) {
    const rule = byName.get(el.name);
    const props = propsOf(el);
    if (offKey && props.some((p) => p.name === offKey && p.kind === 'boolean' && p.value === false)) continue;
    const [head, ...rest] = rule.items.split('.');
    const prop = props.find((p) => p.name === head);
    if (prop?.kind !== 'json') continue;
    const list = rest.length ? valueAt(prop.value, rest.join('.')) : prop.value;
    for (const item of Array.isArray(list) ? list : []) {
      const question = plain(valueAt(item, rule.question));
      const answer = plain(valueAt(item, rule.answer));
      if (question && answer) items.push({ question, answer });
    }
  }
  return { items, components: found.length };
}
