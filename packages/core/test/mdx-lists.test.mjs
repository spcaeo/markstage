// Lists and groups in MDX component settings (docs/MDX.md "Lists and groups"): a setting that is only data
// (`items={[{ q: 'Why?', a: 'Because.' }]}`) reads as a `json` setting and is written back as data: a changed word
// rewrites only that text, in its own quote style; an added, moved or deleted row writes the list again in the style
// of the old one; code (a name, a call, a spread, a comment inside) is never made data, and nothing but data is written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createConverter, mdxCodeOf, rawHtmlOf } from '../src/index.mjs';
import { NOT_DATA, dataOf, patchText, serialize, styleOf } from '../src/markdown/mdx-literal.mjs';
import { mdxParser } from '../src/markdown/mdx.mjs';

const mdx = createConverter({ mdx: true });
const FAQ = `<Faq
  title="Questions"
  items={[
    { q: 'What does it cost?', a: 'Nothing to start.' },
    { q: "Can I cancel?", a: 'Any time.' },
  ]}
/>
`;
const load = (text) => {
  const { doc } = mdx.mdToDoc(text);
  return { doc, node: doc.content[0] };
};
const lines = (a, b) => b.split('\n').filter((l, i) => l !== a.split('\n')[i]);

test('a list of objects is a json setting; code in a setting stays an expression', () => {
  const { node } = load(FAQ);
  assert.deepEqual(node.attrs.props.map((p) => [p.name, p.kind]), [['title', 'string'], ['items', 'json']]);
  assert.deepEqual(node.attrs.props[1].value, [
    { q: 'What does it cost?', a: 'Nothing to start.' },
    { q: 'Can I cancel?', a: 'Any time.' },
  ]);
  const kinds = (text) => load(text).node.attrs.props.map((p) => p.kind);
  assert.deepEqual(kinds('<X a={[1, 2]} b={{ c: "d" }} e={[]} f={{}} />\n'), ['json', 'json', 'json', 'json']);
  assert.deepEqual(kinds('<X a={rows} b={getRows()} c={[...rows]} d={[a, b]} e={{ [k]: 1 }} f={{ ...o }} g={{ a }} h={[1, , 2]} />\n'), Array(8).fill('expression'));
  assert.deepEqual(kinds('<X a={`x ${y}`} b={() => 1} c={[/re/]} d={[1n]} e={{ get x() { return 1 } }} f={{ "__proto__": 1 }} g={{ a: 1, a: 2 }} />\n'), Array(7).fill('expression'));
  assert.deepEqual(kinds('<X a={[1, /* two */ 2]} />\n'), ['expression'], 'a comment inside would be lost: kept as code');
  assert.deepEqual(kinds('<X n={3} t={true} s="x" u={`plain`} v={-4} />\n'), ['number', 'boolean', 'string', 'expression', 'number'], 'single values keep their kinds');
});

test('what is read: quotes, bare or quoted keys, template text, negative numbers, null', () => {
  const { node } = load("<X a={[{ 'k-1': `t`, n: -2.5, z: null, b: false }]} />\n");
  assert.deepEqual(node.attrs.props[0].value, [{ 'k-1': 't', n: -2.5, z: null, b: false }]);
});

test('open and save with no edit: the same bytes', () => {
  const { doc } = load(FAQ);
  assert.equal(mdx.docToMd(doc, FAQ), FAQ);
  assert.equal(mdx.changedBlocks(doc, FAQ), 0);
});

test('changing a word rewrites only that text, in its own quote style', () => {
  const { doc, node } = load(FAQ);
  node.attrs.props[1].value[0].a = 'Nothing, to start with.';
  node.attrs.props[1].value[1].q = "Can't I cancel?";
  const out = mdx.docToMd(doc, FAQ);
  assert.deepEqual(lines(FAQ, out), [`    { q: 'What does it cost?', a: 'Nothing, to start with.' },`, `    { q: "Can't I cancel?", a: 'Any time.' },`]);
  assert.equal(out.split('\n').length, FAQ.split('\n').length);
  // read back as typed
  assert.deepEqual(load(out).node.attrs.props[1].value[1], { q: "Can't I cancel?", a: 'Any time.' });
  // a quote of the text's own style is escaped, never by switching quotes
  node.attrs.props[1].value[0].a = "It's free";
  assert.deepEqual(lines(FAQ, mdx.docToMd(doc, FAQ)).filter((l) => l.includes("free")), [`    { q: 'What does it cost?', a: 'It\\'s free' },`]);
  // a number and a flag in place
  const t = load('<X rows={[{ n: 1, on: true, label: "a" }]} />\n');
  t.node.attrs.props[0].value[0].n = 20;
  t.node.attrs.props[0].value[0].on = false;
  assert.equal(mdx.docToMd(t.doc, '<X rows={[{ n: 1, on: true, label: "a" }]} />\n'), '<X rows={[{ n: 20, on: false, label: "a" }]} />\n');
});

test('a row added, moved or deleted writes the list again in the old style', () => {
  const { doc, node } = load(FAQ);
  const rows = node.attrs.props[1].value;
  node.attrs.props[1].value = [...rows, { q: 'Is there a trial?', a: 'Yes.' }];
  assert.equal(
    mdx.docToMd(doc, FAQ),
    `<Faq
  title="Questions"
  items={[
    { q: 'What does it cost?', a: 'Nothing to start.' },
    { q: 'Can I cancel?', a: 'Any time.' },
    { q: 'Is there a trial?', a: 'Yes.' },
  ]}
/>
`,
    'single quotes (the first text in it), bare keys, a row each, a trailing comma and the indent are kept',
  );
  node.attrs.props[1].value = [rows[1], rows[0]];
  assert.equal(mdx.docToMd(doc, FAQ).split('\n')[3], "    { q: 'Can I cancel?', a: 'Any time.' },");
  node.attrs.props[1].value = [rows[0]];
  assert.equal(mdx.docToMd(doc, FAQ), FAQ.replace(/    \{ q: "Can I cancel[^\n]*\n/, ''));
});

test('a list on one line stays on one line; quoted keys and double quotes are kept', () => {
  const text = '<Cards items={[{ "title": "A", "text": "x" }]} />\n';
  const { doc, node } = load(text);
  node.attrs.props[0].value = [...node.attrs.props[0].value, { title: 'B', text: 'y' }];
  assert.equal(mdx.docToMd(doc, text), '<Cards items={[{ "title": "A", "text": "x" }, { "title": "B", "text": "y" }]} />\n');
  const plain = '<Tags tags={[ \'a\', \'b\' ]} />\n';
  const t = load(plain);
  t.node.attrs.props[0].value = ['a', 'b', 'c'];
  assert.equal(mdx.docToMd(t.doc, plain), "<Tags tags={['a', 'b', 'c']} />\n");
});

test('an object setting: a group of fields', () => {
  const text = '<Hero cta={{ label: "Go", href: "/go/" }} />\n';
  const { doc, node } = load(text);
  node.attrs.props[0].value.label = 'Start';
  assert.equal(mdx.docToMd(doc, text), '<Hero cta={{ label: "Start", href: "/go/" }} />\n');
  node.attrs.props[0].value = { label: 'Start', href: '/go/', extra: 'x' };
  assert.equal(mdx.docToMd(doc, text), '<Hero cta={{ label: "Start", href: "/go/", extra: "x" }} />\n');
});

test('a multi-line object list in a container keeps the body and the other settings', () => {
  const text = '<Panel\n  kind="faq"\n  items={[\n    {\n      q: "One",\n      a: "Two",\n    },\n  ]}\n>\n  Body text.\n</Panel>\n';
  const { doc, node } = load(text);
  assert.equal(node.type, 'mdxContainer');
  node.attrs.props[1].value = [...node.attrs.props[1].value, { q: 'Three', a: 'Four' }];
  assert.equal(mdx.docToMd(doc, text), '<Panel\n  kind="faq"\n  items={[\n    {\n      q: "One",\n      a: "Two",\n    },\n    {\n      q: "Three",\n      a: "Four",\n    },\n  ]}\n>\n  Body text.\n</Panel>\n');
});

test('only data is written: anything else leaves the file as it was', () => {
  const { doc, node } = load(FAQ);
  let n = 0;
  for (const bad of [() => 1, NaN, Infinity, { __proto__: null, a: 1 }, JSON.parse('{"__proto__": 1}'), [new Date()], [undefined], { a: Symbol('x') }]) {
    node.attrs.props[1].value = bad;
    assert.equal(mdx.docToMd(doc, FAQ), FAQ, `refused: #${n++}`);
  }
  // text that looks like code is text: quoted, escaped
  node.attrs.props[1].value = [{ q: '"); alert(1); ("', a: 'x\n${y}`z\\' }];
  const out = mdx.docToMd(doc, FAQ);
  assert.deepEqual(load(out).node.attrs.props[1].value, [{ q: '"); alert(1); ("', a: 'x\n${y}`z\\' }], 'reads back as typed');
  assert.ok(!/alert\(1\)(?!.*")/.test(out.split('\n')[3] ?? ''), 'still inside a string');
});

test('a json setting is data, not code, for the raw-HTML rule; code is still code', () => {
  const text = '<Faq items={[{ q: "a" }]} data={saves} />\n';
  const { doc, node } = load(text);
  const before = rawHtmlOf(doc);
  assert.deepEqual(mdxCodeOf(node), '<Faq items=json data={saves}>');
  node.attrs.props[0].value = [{ q: 'b' }, { q: 'c' }];
  assert.deepEqual(rawHtmlOf(doc), before, 'a list of data is not code');
  node.attrs.props[1].value = 'other';
  assert.notDeepEqual(rawHtmlOf(doc), before, 'a code setting that is changed counts as changed code (refused for a role without the right)');
});

test('a component in a list item keeps its data settings as written', () => {
  const text = '- <Faq items={[{ q: "a" }]} />\n- two\n';
  const { doc } = mdx.mdToDoc(text);
  assert.equal(mdx.docToMd(doc, text), text);
});

// ---- the reader and writer on their own ------------------------------------------------------------------------

const expr = (src) => {
  const tree = mdxParser.parse(`<X a={${src}} />\n`);
  const el = tree.children[0];
  return { node: el.attributes[0].value.data.estree.body[0].expression, source: `<X a={${src}} />\n` };
};

test('dataOf, patchText, styleOf and serialize', () => {
  assert.equal(dataOf(expr('foo').node), NOT_DATA);
  assert.deepEqual(dataOf(expr('{ a: [1, "b", null, true], "c-d": -1 }').node), { a: [1, 'b', null, true], 'c-d': -1 });
  const { node, source } = expr("[{ a: 'x', b: 1 }, { a: 'y', b: 2 }]");
  const old = dataOf(node);
  assert.equal(patchText(source, node, old, [{ a: 'x', b: 1 }, { a: "z'q", b: 2 }]), "[{ a: 'x', b: 1 }, { a: 'z\\'q', b: 2 }]");
  assert.equal(patchText(source, node, old, old), "[{ a: 'x', b: 1 }, { a: 'y', b: 2 }]");
  assert.equal(patchText(source, node, old, [old[0]]), null, 'a row fewer: the shape changed');
  assert.deepEqual(styleOf(source, node, 6), { quote: "'", bareKeys: true, spaced: true, layout: 'inline', unit: '  ', base: '', trailing: false });
  assert.equal(serialize([{ a: 'x', n: 3 }], styleOf(source, node, 6)), "[{ a: 'x', n: 3 }]");
  assert.throws(() => serialize([() => 1], styleOf(source, node, 6)), /Only text/);
  assert.throws(() => serialize({ ['__proto__']: 1, ...JSON.parse('{"__proto__": 1}') }, styleOf(source, node, 6)), /not allowed/);
});
