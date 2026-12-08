// FAQ items held by components in an MDX entry (src/mdx-faq.mjs): the collection's `faq` is checked when the config is
// read, and the items are read from the MDX as data, with the answer's Markdown as plain text.
import assert from 'node:assert/strict';
import test from 'node:test';
import { markdownText } from '../src/markdown/plain.mjs';
import { faqConfigOf, faqFromMdx } from '../src/mdx-faq.mjs';
import { normalizeConfig } from '../src/site-config.mjs';

const fail = (m) => {
  throw new Error(m);
};
const rules = (faq) => faqConfigOf({ id: 'posts', format: 'mdx', faq }, fail);
const RULE = [{ component: 'Faq', items: 'items', question: 'q', answer: 'a' }];

test('faq: one component, or a list; the defaults are items, question and answer', () => {
  assert.equal(rules(undefined), null);
  assert.deepEqual(rules({ component: 'Faq' }), [{ component: 'Faq', items: 'items', question: 'question', answer: 'answer' }]);
  assert.deepEqual(rules({ component: 'Faq', items: 'rows', question: 'q', answer: 'a' }), [{ component: 'Faq', items: 'rows', question: 'q', answer: 'a' }]);
  assert.deepEqual(rules([{ component: 'Faq' }, { component: 'Ui.Accordion', items: 'data.rows' }]).map((r) => [r.component, r.items]), [['Faq', 'items'], ['Ui.Accordion', 'data.rows']]);
});

test('faq: a wrong setting is refused in plain words', () => {
  assert.throws(() => faqConfigOf({ id: 'posts', format: 'md', faq: { component: 'Faq' } }, fail), /read from MDX.*"md"/);
  assert.throws(() => faqConfigOf({ id: 'pages', format: 'json', faq: { component: 'Faq' } }, fail), /faq section/);
  assert.throws(() => rules('Faq'), /must be an object/);
  assert.throws(() => rules([]), /at least one component/);
  assert.throws(() => rules({}), /component must be the name/);
  assert.throws(() => rules({ component: 'my faq' }), /component must be the name/);
  assert.throws(() => rules({ component: 'Faq', items: 'a b' }), /items must be a key/);
  assert.throws(() => rules({ component: 'Faq', title: 'x' }), /"title" is not a setting of faq/);
  assert.throws(() => rules([{ component: 'Faq' }, { component: 'Faq' }]), /named twice/);
});

test('faq: normalizeConfig keeps it on the collection, and null when there is none', () => {
  const cfg = normalizeConfig(
    {
      siteName: 'E',
      siteUrl: 'https://example.com',
      collections: [
        { id: 'posts', format: 'mdx', dir: 'src/content/posts', url: '/blog/{id}/', faq: { component: 'Faq', question: 'q', answer: 'a' } },
        { id: 'docs', format: 'md', dir: 'src/content/docs' },
      ],
    },
    '/tmp/site',
  );
  assert.deepEqual(cfg.collections[0].faq, [{ component: 'Faq', items: 'items', question: 'q', answer: 'a' }]);
  assert.equal(cfg.collections[1].faq, null);
  assert.throws(
    () => normalizeConfig({ siteName: 'E', siteUrl: 'https://example.com', collections: [{ id: 'docs', format: 'md', dir: 'src/content/docs', faq: { component: 'Faq' } }] }, '/tmp/site'),
    /collection "docs" faq/,
  );
});

test('items written as data are read: a block component, an inline one and one inside another component', () => {
  const mdx = `import Faq from '../Faq.astro';

# Title

<Faq items={[{ q: 'Why?', a: 'Because.' }, { q: "How much?", a: "Free." }]} />

Text with <Faq items={[{ q: 'Inline?', a: 'Yes.' }]} /> inside.

<Section>
  <Faq items={[{ q: 'Nested?', a: 'Yes.' }]} title="x" />
</Section>
`;
  const r = faqFromMdx(mdx, RULE);
  assert.equal(r.components, 3);
  assert.deepEqual(r.items, [
    { question: 'Why?', answer: 'Because.' },
    { question: 'How much?', answer: 'Free.' },
    { question: 'Inline?', answer: 'Yes.' },
    { question: 'Nested?', answer: 'Yes.' },
  ]);
});

test('markdown and HTML in an answer become plain text through htmlText', () => {
  const mdx = `<Faq items={[{ q: 'What is **it**?', a: 'A [link](https://example.com/x) and *emphasis*, \`code\`.\\n\\n- one\\n- two\\n\\nSee <b>this</b> &amp; that&nbsp;now.' }]} />`;
  const [i] = faqFromMdx(mdx, RULE).items;
  assert.equal(i.question, 'What is it?');
  assert.equal(i.answer, 'A link and emphasis, code. one two See this & that now.');
});

test('a component with structuredData={false} is left out; the key can be renamed; other values change nothing', () => {
  const mdx = `<Faq items={[{ q: 'A?', a: 'a' }]} structuredData={false} />\n\n<Faq items={[{ q: 'B?', a: 'b' }]} structuredData="false" />\n\n<Faq items={[{ q: 'C?', a: 'c' }]} hide={false} />`;
  assert.deepEqual(faqFromMdx(mdx, RULE).items.map((i) => i.question), ['B?', 'C?']);
  assert.deepEqual(faqFromMdx(mdx, RULE, { offKey: 'hide' }).items.map((i) => i.question), ['A?', 'B?']);
});

test('what cannot be read as data is left out, not guessed: a variable, a spread, an empty or half item', () => {
  const mdx = `import faqs from './faqs.js';\n\n<Faq items={faqs} />\n\n<Faq {...props} />\n\n<Faq items="text" />\n\n<Faq items={[{ q: 'No answer' }, { a: 'No question' }, { q: 'Ok?', a: 'Ok.' }, 'x', null]} />`;
  const r = faqFromMdx(mdx, RULE);
  assert.equal(r.components, 4);
  assert.deepEqual(r.items, [{ question: 'Ok?', answer: 'Ok.' }]);
});

test('several kinds of component, and dotted keys', () => {
  const rs = faqConfigOf({ id: 'p', format: 'mdx', faq: [{ component: 'Faq' }, { component: 'Accordion', items: 'data.rows', question: 'head.text', answer: 'body' }] }, fail);
  const mdx = `<Faq items={[{ question: 'One?', answer: 'Yes.' }]} />\n\n<Accordion data={{ rows: [{ head: { text: 'Two?' }, body: 'Yes too.' }] }} />\n\n<Other items={[{ question: 'Never?', answer: 'No.' }]} />`;
  assert.deepEqual(faqFromMdx(mdx, rs).items.map((i) => i.question), ['One?', 'Two?']);
});

test('no rules, an empty body or no component gives nothing, and a broken file throws what the reader throws', () => {
  assert.deepEqual(faqFromMdx('<Faq items={[]} />', null), { items: [], components: 0 });
  assert.deepEqual(faqFromMdx('', RULE), { items: [], components: 0 });
  assert.deepEqual(faqFromMdx('Just words.', RULE), { items: [], components: 0 });
  assert.throws(() => faqFromMdx('<Faq items={[', RULE));
});

test('markdownText: the words with the marks gone', () => {
  assert.equal(markdownText('# Head\n\nA **bold** [link](u) ![alt text](i.png) `x`.\n\n> quote\n\n1. a\n2. b\n\n| h | i |\n|---|---|\n| 1 | 2 |'), 'Head A bold link alt text x. quote a b h i 1 2');
  assert.equal(markdownText('a  \nb'), 'a b');
  assert.equal(markdownText(''), '');
  assert.equal(markdownText(null), '');
  assert.equal(markdownText('plain <em>html</em> stays for htmlText'), 'plain <em>html</em> stays for htmlText');
});
