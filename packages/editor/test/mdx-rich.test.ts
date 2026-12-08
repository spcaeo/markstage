// Rich text in a component's setting (docs/MDX.md "Rich text in a setting"), without a browser: which settings the site
// declares as Markdown, how the panel's model marks them, what the small editor can draw, and how an edited document is
// written back. The box in a real browser: packages/server/e2e/mdx-rich.e2e.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConverter, richOf } from '@markstage/core';
import { propFields, withProp, withRows, type Prop } from '../src/mdx/model.ts';
import { drawable, richDoc, richMarkdown } from '../src/mdx/rich.ts';

const mdx = createConverter({ mdx: true });
const TEXT = `<Faq
  intro="Short **intro**."
  items={[
    { q: 'What does it cost?', a: 'Nothing to start.' },
    { q: 'Can I cancel?', a: 'Any time.' },
  ]}
  cta={{ label: 'Go', note: 'Free *today*' }}
  points={['one', 'two']}
/>
`;
const props = mdx.mdToDoc(TEXT).doc.content![0]!.attrs!.props as Prop[];
const rich = richOf({ Faq: { rich: ['intro', 'items.a', 'cta.note', 'points', 'items.nope'] } }, 'Faq');

test('the settings the site declares as Markdown are marked; the others are as before', () => {
  const f = propFields(props, false, rich);
  assert.deepEqual(f.map((x) => [x.label, x.control]), [['intro', 'text'], ['items', 'list'], ['cta', 'group'], ['points', 'list']]);
  assert.equal((f[0] as { rich?: boolean }).rich, true);
  assert.deepEqual((f[1] as { rich: string[] }).rich, ['a'], 'a field the items do not have is ignored');
  assert.deepEqual((f[2] as { rich: string[] }).rich, ['note']);
  assert.deepEqual((f[3] as { rich: string[] }).rich, ['value'], 'a list of words: the setting itself');
  const plain = propFields(props);
  assert.equal((plain[0] as { rich?: boolean }).rich, undefined);
  assert.deepEqual((plain[1] as { rich: string[] }).rich, []);
  // only text is rich: a number or a switch of the same name is not
  const odd = richOf({ X: { rich: ['n', 'on'] } }, 'X');
  const g = propFields([{ name: 'n', kind: 'number', value: 3 }, { name: 'on', kind: 'boolean', value: true }], false, odd);
  assert.deepEqual(g.map((x) => (x as { rich?: boolean }).rich), [undefined, undefined]);
});

test('a rich text setting keeps its paragraphs; any other text setting is one line', () => {
  assert.equal(withProp(props, 0, 'One.\n\nTwo.', true)![0]!.value, 'One.\n\nTwo.');
  assert.equal(withProp(props, 0, 'One.\n\nTwo.')![0]!.value, 'One. Two.');
});

test('a row of rich text: the answer changes, the other row stays the item it was', () => {
  const f = propFields(props, false, rich)[1] as Extract<ReturnType<typeof propFields>[number], { control: 'list' }>;
  const rows = f.rows.map((r) => ({ ...r }));
  rows[0]!.a = 'Free.\n\n- one\n- two';
  const next = withRows(props, 1, rows)!;
  assert.deepEqual(next[1]!.value, [{ q: 'What does it cost?', a: 'Free.\n\n- one\n- two' }, { q: 'Can I cancel?', a: 'Any time.' }]);
});

test('the small editor draws plain Markdown; a table, a picture or raw HTML is left as Markdown', () => {
  assert.ok(richDoc('One **bold**, _italic_, `code` and a [link](/x/).\n\n- a\n- b\n\n1. x\n2. y\n\n> quote'));
  assert.ok(richDoc(''));
  assert.equal(richDoc('| a | b |\n| - | - |\n| 1 | 2 |'), null);
  assert.equal(richDoc('![alt](/a.png)'), null);
  assert.equal(richDoc('Some <span>raw</span> HTML'), null);
  assert.equal(richDoc('---\ntitle: x\n---\nText'), null, 'lines that would read as frontmatter');
  assert.equal(drawable({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'underline' }] }] }] }), false);
});

test('an edited document is written as Markdown: an unchanged block stays as it was, a changed one is printed again', () => {
  const was = 'First paragraph, kept *as it is*.\n\nSecond one.';
  const doc = richDoc(was)!;
  assert.equal(richMarkdown(doc, was), was, 'no edit: the same text');
  const edited = structuredClone(doc);
  edited.content![1]!.content = [{ type: 'text', text: 'Second ' }, { type: 'text', text: 'one', marks: [{ type: 'bold' }] }, { type: 'text', text: '.' }];
  assert.equal(richMarkdown(edited, was), 'First paragraph, kept *as it is*.\n\nSecond **one**.');
  // empty in, text in; text out, empty
  const blank = richDoc('')!;
  blank.content = [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }];
  assert.equal(richMarkdown(blank, ''), 'Hi');
  assert.equal(richMarkdown(richDoc('')!, ''), '');
});
