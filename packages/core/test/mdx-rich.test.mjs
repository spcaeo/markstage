// Rich text in a component's setting (docs/MDX.md "Rich text in a setting"): `components` in the site config names the
// settings that hold Markdown; the save writes a Markdown string like any other text, data only, in its own quote style,
// and as one line where it can.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, clientConfig, normalizeConfig } from '@markstage/core/site-config';
import { createConverter, richOf } from '../src/index.mjs';

const mdx = createConverter({ mdx: true });
const load = (text) => {
  const { doc } = mdx.mdToDoc(text);
  return { doc, node: doc.content[0] };
};
const lines = (a, b) => b.split('\n').filter((l, i) => l !== a.split('\n')[i]);
const edit = (text, name, value) => {
  const { doc, node } = load(text);
  node.attrs.props = node.attrs.props.map((p) => (p.name === name ? { ...p, value } : p));
  return mdx.docToMd(doc, text);
};

test('components: the settings that hold rich text, checked; passed to the editor only when named', () => {
  const base = { collections: [] };
  const ok = normalizeConfig({ ...base, components: { Faq: { rich: ['items.a', 'intro', 'items.a'] }, 'Ui.Note': { rich: ['body'] }, Plain: {} } }, '/tmp/x');
  assert.deepEqual(ok.components, { Faq: { rich: ['items.a', 'intro'] }, 'Ui.Note': { rich: ['body'] }, Plain: { rich: [] } });
  assert.deepEqual(clientConfig(ok).components, ok.components);
  assert.equal('components' in clientConfig(normalizeConfig(base, '/tmp/x')), false);
  assert.deepEqual(normalizeConfig(base, '/tmp/x').components, {});
  const bad = (components, re) => assert.throws(() => normalizeConfig({ ...base, components }, '/tmp/x'), (e) => e instanceof ConfigError && re.test(e.message));
  bad([], /components must be an object/);
  bad({ 'not a name': {} }, /not a component name/);
  bad({ Faq: 'items.a' }, /components\.Faq must be/);
  bad({ Faq: { rich: 'a' } }, /rich must be a list/);
  bad({ Faq: { rich: ['a.b.c'] } }, /must be a setting name, or a setting and a field/);
  bad({ Faq: { rich: [''] } }, /must be a setting name/);
  bad({ Faq: { rich: [], look: 1 } }, /only "rich" is known/);
});

test('richOf: whole settings and the fields of a list or group', () => {
  const r = richOf({ Faq: { rich: ['items.a', 'items.note', 'intro'] } }, 'Faq');
  assert.deepEqual([...r.whole], ['intro']);
  assert.deepEqual([...r.fields.get('items')], ['a', 'note']);
  const none = richOf({ Faq: { rich: ['items.a'] } }, 'Other');
  assert.equal(none.whole.size + none.fields.size, 0);
  assert.equal(richOf(undefined, 'Faq').fields.size, 0);
});

test('a text setting: line breaks are written as &#10;, on one line, in the quote it had', () => {
  assert.equal(edit("<Note body='Short.' />\n", 'body', 'One **bold**.\n\nTwo.'), "<Note body='One **bold**.&#10;&#10;Two.' />\n");
  const back = load(edit('<Note body="Short." />\n', 'body', 'One.\n\nTwo & "three".')).node.attrs.props[0].value;
  assert.equal(back, 'One.\n\nTwo & "three".');
  // a value that already had real line breaks keeps them
  assert.equal(edit('<Note body="One.\n\nTwo." />\n', 'body', 'One.\n\nTwo!'), '<Note body="One.\n\nTwo!" />\n');
});

test('a list: one answer changes as one line; \\n inside a quoted string, real breaks inside a template', () => {
  const faq = (a) => `<Faq\n  items={[\n    { q: 'Cost?', a: ${a} },\n    { q: 'Cancel?', a: 'Any time.' },\n  ]}\n/>\n`;
  const next = [{ q: 'Cost?', a: 'Free.\n\n- a\n- b' }, { q: 'Cancel?', a: 'Any time.' }];
  const quoted = edit(faq("'Nothing.'"), 'items', next);
  assert.equal(quoted, faq("'Free.\\n\\n- a\\n- b'"));
  assert.equal(lines(faq("'Nothing.'"), quoted).length, 1);
  assert.equal(edit(faq('`Nothing.`'), 'items', next), faq('`Free.\n\n- a\n- b`'));
  assert.deepEqual(load(quoted).node.attrs.props[0].value, next);
});

test('rich text with an apostrophe in a single-quoted list keeps its quote style', () => {
  const text = "<Faq items={[{ q: 'Why?', a: 'Because.' }]} />\n";
  const out = edit(text, 'items', [{ q: 'Why?', a: "It's **fine**." }]);
  assert.equal(out, "<Faq items={[{ q: 'Why?', a: 'It\\'s **fine**.' }]} />\n");
});
