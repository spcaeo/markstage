// MDX in the editor (src/mdx/, docs/MDX.md), without a browser: what a component card says, which settings the
// side panel lets a writer change (text, number, on/off) and which it shows as code, what a typed value becomes,
// and the guard that keeps the imports and exports as they are. The cards and the panel in a real browser:
// packages/server/e2e/mdx.e2e.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConverter } from '@markstage/core';
import { Schema } from '@tiptap/pm/model';
import { blankRow, codeWords, componentName, esmKept, nounOf, propFields, propText, withProp, withRows, type Prop } from '../src/mdx/model.ts';

const mdx = createConverter({ mdx: true });
const TEXT = `import { Callout } from './Callout.astro';
import Chart from './Chart.astro';

Intro.

<Callout type="tip" open count={3} data={rows} {...rest}>
  Inside.
</Callout>
`;
const doc = mdx.mdToDoc(TEXT).doc;
const callout = doc.content.find((n) => n.type === 'mdxContainer')!;
const props = callout.attrs!.props as Prop[];

test('the card names the component and shows its settings as written', () => {
  assert.equal(componentName(callout.attrs!), 'Callout');
  assert.equal(componentName({ name: null }), 'Fragment');
  assert.deepEqual(props.map(propText), ['type="tip"', 'open', 'count={3}', 'data={…}', '{...rest}']);
  assert.equal(propText({ name: 'open', kind: 'boolean', value: false }), 'open={false}');
});

test('the panel: text, number and on/off can be changed; code is shown as written', () => {
  const fields = propFields(props);
  assert.deepEqual(
    fields.map((f) => [f.label, f.control, f.value]),
    [
      ['type', 'text', 'tip'],
      ['open', 'switch', true],
      ['count', 'number', '3'],
      ['data', 'code', '{rows}'],
      ['Spread', 'code', '{...rest}'],
    ],
  );
  // in a list or a quotation the props cannot be placed again: all read-only
  assert.ok(propFields(props, true).every((f) => f.control === 'code'));
});

test('a typed value: a number must be one, code never changes, a line break is a space', () => {
  assert.equal(withProp(props, 0, 'warn\nnow')![0].value, 'warn now');
  assert.equal(withProp(props, 1, false)![1].value, false);
  assert.equal(withProp(props, 2, ' 12 ')![2].value, 12);
  assert.equal(withProp(props, 2, 'twelve'), null);
  assert.equal(withProp(props, 2, ''), null);
  assert.equal(withProp(props, 3, 'other'), null, 'an expression');
  assert.equal(withProp(props, 4, 'x'), null, 'a spread');
  assert.equal(withProp(props, 9, 'x'), null);
});

test('a setting changed in the panel saves as that one value, in its own quote style', () => {
  const edited = structuredClone(doc);
  const c = edited.content.find((n) => n.type === 'mdxContainer')!;
  c.attrs!.props = withProp(withProp(c.attrs!.props, 0, 'warn')!, 2, '4');
  assert.equal(mdx.docToMd(edited, TEXT), TEXT.replace('type="tip" open count={3}', 'type="warn" open count={4}'));
});

test('the code says what it is, in plain words', () => {
  assert.equal(codeWords('esm', doc.content[0].attrs!.source), 'Uses 2 components: Callout, Chart. Code at the top of the file, kept as written.');
  assert.equal(codeWords('esm', 'export const a = 1;'), 'Code at the top of the file, kept as written.');
  assert.equal(codeWords('expression', '{/* note */}'), 'A note in the code, not shown on the page.');
  assert.match(codeWords('block', '- <X\n/>'), /kept as written/);
});

// the document's shape, as ProseMirror holds it (the node names and attributes the editor's nodes use)
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*' },
    text: {},
    mdxCode: { group: 'block', atom: true, attrs: { kind: { default: 'expression' }, source: { default: '' } } },
    mdxContainer: { group: 'block', content: 'block+', attrs: { name: { default: null }, props: { default: [] }, open: { default: '' }, close: { default: '' }, fixed: { default: false } } },
  },
});
const pm = (json: unknown) => schema.nodeFromJSON(json);
const top = pm({ type: 'doc', content: [doc.content[0], { type: 'paragraph', content: [{ type: 'text', text: 'Intro.' }] }] });

test('the imports and exports stay: not removed, changed, reordered, nor moved down from the top', () => {
  const para = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const esm = doc.content[0];
  assert.equal(esmKept(top, top), true);
  assert.equal(esmKept(top, pm({ type: 'doc', content: [esm, para('Intro, edited.'), para('New.')] })), true, 'prose edits around them');
  assert.equal(esmKept(top, pm({ type: 'doc', content: [para('Intro.')] })), false, 'removed (select all and delete)');
  assert.equal(esmKept(top, pm({ type: 'doc', content: [para('New first.'), esm, para('Intro.')] })), false, 'pushed down from the top');
  assert.equal(esmKept(top, pm({ type: 'doc', content: [{ type: 'mdxCode', attrs: { kind: 'esm', source: "import X from 'y';" } }, para('Intro.')] })), false, 'changed');
  // a file without imports: anything goes
  const plain = pm({ type: 'doc', content: [para('A.')] });
  assert.equal(esmKept(plain, pm({ type: 'doc', content: [para('B.')] })), true);
});

// ---- lists and groups of data (docs/MDX.md "Lists and groups") ----------------------------------------------------

const LISTS = `<Faq
  title="Questions"
  items={[
    { q: 'What does it cost?', a: 'Nothing to start.', stars: 5, pinned: true },
    { q: 'Can I cancel?', a: 'Any time.', stars: null, pinned: false },
  ]}
  tags={['a', 'b']}
  cta={{ label: 'Go', href: '/go/' }}
  nested={[{ a: [1] }]}
  none={[]}
/>
`;
const listDoc = mdx.mdToDoc(LISTS).doc;
const faq = listDoc.content[0]!;
const faqProps = faq.attrs!.props as Prop[];

test('a list of items is a row for each item with a box for each field; a group is a box for each field', () => {
  const fields = propFields(faqProps);
  const list = fields[1]!;
  assert.equal(list.control, 'list');
  if (list.control !== 'list') return;
  assert.equal(list.noun, 'item');
  assert.deepEqual(list.shape.columns.map((c) => [c.key, c.label, c.cell]), [['q', 'Q', 'text'], ['a', 'A', 'text'], ['stars', 'Stars', 'number'], ['pinned', 'Pinned', 'boolean']]);
  assert.deepEqual(list.rows[1], { q: 'Can I cancel?', a: 'Any time.', stars: '', pinned: 'false' });
  const words = fields[2]!;
  assert.equal(words.control === 'list' && words.shape.shape, 'words');
  assert.equal(fields[3]!.control, 'group');
  // a list inside an item, or an empty list, is shown as code; so is everything in a list or a quotation
  assert.deepEqual([fields[4]!.control, fields[5]!.control], ['code', 'code']);
  assert.ok(propFields(faqProps, true).every((f) => f.control === 'code'));
  assert.equal(propText(faqProps[1]!), 'items={[2]}');
  assert.equal(propText(faqProps[3]!), 'cta={{…}}');
});

test('rows written back: a changed word is that word only; an unchanged row is the item as it was (its null)', () => {
  const list = propFields(faqProps)[1]!;
  if (list.control !== 'list') return;
  const rows = list.rows.map((r) => ({ ...r }));
  rows[0]!.a = 'Free to start.';
  const next = withRows(faqProps, 1, rows)!;
  assert.deepEqual((next[1]!.value as Record<string, unknown>[])[0], { q: 'What does it cost?', a: 'Free to start.', stars: 5, pinned: true });
  assert.equal((next[1]!.value as Record<string, unknown>[])[1]!.stars, null, 'untouched: still null, not an empty text');
  const edited = structuredClone(listDoc);
  edited.content[0]!.attrs!.props = next;
  assert.equal(mdx.docToMd(edited, LISTS), LISTS.replace("a: 'Nothing to start.'", "a: 'Free to start.'"), 'only that text changed in the file');
});

test('rows added, moved and deleted; numbers must be numbers; a flag is true or false', () => {
  const list = propFields(faqProps)[1]!;
  if (list.control !== 'list') return;
  const blank = blankRow(list.shape);
  assert.deepEqual(blank, { q: '', a: '', stars: '', pinned: 'false' });
  const added = withRows(faqProps, 1, [...list.rows, { ...blank, q: 'Trial?', stars: '3', pinned: 'true' }])!;
  assert.deepEqual((added[1]!.value as unknown[])[2], { q: 'Trial?', a: '', stars: 3, pinned: true });
  const moved = withRows(faqProps, 1, [list.rows[1]!, list.rows[0]!])!;
  assert.deepEqual((moved[1]!.value as { q: string }[]).map((r) => r.q), ['Can I cancel?', 'What does it cost?']);
  assert.equal((withRows(faqProps, 1, [list.rows[0]!])![1]!.value as unknown[]).length, 1);
  assert.equal(withRows(faqProps, 1, [{ ...blank, stars: 'many' }]), null, 'a number box with a word: nothing is written');
  assert.equal(withRows(faqProps, 0, [{ x: 'y' }]), null, 'a text setting has no rows');
});

test('a list of words, and a group', () => {
  const words = withRows(faqProps, 2, [{ value: 'a' }, { value: 'b' }, { value: 'c' }])!;
  assert.deepEqual(words[2]!.value, ['a', 'b', 'c']);
  const group = withRows(faqProps, 3, [{ label: 'Start', href: '/go/' }])!;
  assert.deepEqual(group[3]!.value, { label: 'Start', href: '/go/' });
  assert.equal(nounOf('categories'), 'category');
  assert.equal(nounOf('cards'), 'card');
  assert.equal(nounOf(null), 'item');
});
