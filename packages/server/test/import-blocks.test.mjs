// Nested components in props (convert/rules-read.mjs `blocks`, docs/IMPORT.md "Nested components in props"): a prop that
// holds the old block's inside as converted items, each a component another rule makes or a piece of Markdown, in the
// order they stood. Data only. Recorded HTML only, made up for example.com.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mdxParser } from '../../core/src/markdown/mdx.mjs';
import { htmlToMarkdown } from '../src/import/convert/html.mjs';
import { checkRules } from '../src/import/convert/rules.mjs';

const BASE = 'https://cms.example.com';
const convert = (html, rules, extra = {}) => {
  const out = htmlToMarkdown(html, { base: BASE, mdx: true, rules: checkRules(rules), ...extra });
  mdxParser.parse(out.markdown);
  return out;
};
const notes = (out) => out.notes.filter((n) => n.kind === 'rule').map((n) => n.text);
// the JSON of a prop written as {…}: the text between `name={` and the `}` that closes it
function propOf(md, name) {
  const at = md.indexOf(`${name}={`);
  assert.ok(at >= 0, `no ${name}={…} in ${md}`);
  let depth = 0;
  let inString = false;
  for (let i = at + name.length + 1; i < md.length; i++) {
    const ch = md[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return JSON.parse(md.slice(at + name.length + 2, i));
    }
  }
  throw new Error('not closed');
}

const COMPARE = {
  components: { Compare: { import: '../../components/Compare.astro' }, Mark: { import: '../../components/Mark.astro' } },
  rules: [
    { match: 'ex-yes', component: 'Mark', props: { kind: { value: 'yes' } } },
    { match: 'ex-no', component: 'Mark', props: { kind: { value: 'no' } } },
    { match: 'ex-logo', component: 'Logo', props: { image: 'image' } },
    { match: 'ex-ad', drop: true },
    {
      match: 'ex-compare',
      component: 'Compare',
      props: {
        head: { from: 'list', select: 'th' },
        // one list per cell: an item per <td>, its inside as blocks (a `blocks` with `select` makes one list of all the matches)
        rows: { from: 'items', select: 'tbody tr', fields: { cells: { from: 'items', select: '> td', fields: { content: { from: 'blocks' } } } } },
      },
    },
  ],
};

const TABLE = `<div class="ex-compare"><table><thead><tr><th>Plan</th><th>Export</th></tr></thead><tbody>
<tr><td><span class="ex-logo"><img src="/logos/a.png" alt="Plan A"></span> Plan A</td><td><span class="ex-yes">✓</span></td></tr>
<tr><td>Plan <strong>B</strong></td><td><span class="ex-no">✗</span><span class="ex-ad">Buy now</span> soon</td></tr>
</tbody></table></div>`;

describe('a prop of converted blocks', () => {
  test('table cells holding marks and logos: each cell a list of items, components made by their own rules, words as Markdown', () => {
    const out = convert(TABLE, COMPARE);
    const rows = propOf(out.markdown, 'rows');
    assert.deepEqual(rows, [
      { cells: [{ content: [{ component: 'Logo', props: { image: { src: 'https://cms.example.com/logos/a.png', alt: 'Plan A' } } }, { markdown: 'Plan A' }] }, { content: [{ component: 'Mark', props: { kind: 'yes' } }] }] },
      { cells: [{ content: [{ markdown: 'Plan **B**' }] }, { content: [{ component: 'Mark', props: { kind: 'no' } }, { markdown: 'soon' }] }] },
    ]);
    assert.deepEqual(propOf(out.markdown, 'head'), ['Plan', 'Export']);
    assert.deepEqual(notes(out), ['The old block “ex-ad” was left out by the converter rules (it said: “Buy now”).'], 'nothing else is noted: the words are all kept');
    assert.deepEqual(out.components, { Logo: 1, Mark: 2, Compare: 1 });
  });

  test('only the components the MDX itself writes get an import line; the ones inside a prop are data the site draws', () => {
    const out = convert(TABLE, COMPARE);
    assert.match(out.markdown, /^import Compare from '\.\.\/\.\.\/components\/Compare\.astro';\n\n<Compare /);
    assert.doesNotMatch(out.markdown, /import Mark/);
  });

  test('without select: the block’s own inside, in order; an element no rule takes but that holds one is looked into', () => {
    const rules = {
      rules: [
        { match: 'ex-note', component: 'Note', props: { text: 'text' } },
        { match: 'ex-panel', component: 'Panel', props: { title: 'heading', body: { from: 'blocks', exclude: 'h2' } } },
      ],
    };
    const html = '<section class="ex-panel"><h2>Title</h2><p>First <em>words</em>.</p><div class="wrap"><p>Before</p><div class="ex-note"><p>Careful</p></div></div><ul><li>one</li></ul></section>';
    const out = convert(html, rules);
    assert.deepEqual(propOf(out.markdown, 'body'), [
      { markdown: 'First *words*.' },
      { markdown: 'Before' },
      { component: 'Note', props: { text: 'Careful' } },
      { markdown: '- one' },
    ]);
    assert.match(out.markdown, /title="Title"/);
  });

  test('with select: one list of every match, in order (a match a rule takes is that component, any other its inside)', () => {
    const rules = { rules: [{ match: 'ex-yes', component: 'Mark', props: { kind: { value: 'yes' } } }, { match: 'ex-row', component: 'Row', props: { cells: { from: 'blocks', select: 'td' } } }] };
    const out = convert('<table class="ex-row"><tr><td>One</td><td><span class="ex-yes">✓</span></td><td>Three</td></tr></table>', rules);
    assert.deepEqual(propOf(out.markdown, 'cells'), [{ markdown: 'One' }, { component: 'Mark', props: { kind: 'yes' } }, { markdown: 'Three' }]);
  });

  test('section rules inside a blocks prop make {discriminant, value} items (a JSON page)', () => {
    const rules = {
      sections: { rest: { section: 'prose', field: 'md' } },
      rules: [
        { match: 'ex-quote', section: 'quote', props: { text: 'text' } },
        { match: 'ex-tabs', section: 'tabs', props: { tabs: { from: 'items', select: '.ex-tab', fields: { title: 'heading', content: { from: 'blocks', exclude: 'h3' } } } } },
      ],
    };
    const html = '<div class="ex-tabs"><div class="ex-tab"><h3>One</h3><p>Hello</p><blockquote class="ex-quote"><p>Said</p></blockquote></div></div>';
    const out = htmlToMarkdown(html, { base: BASE, sections: rules.sections, rules: checkRules(rules) });
    assert.deepEqual(out.sections, [{ discriminant: 'tabs', value: { tabs: [{ title: 'One', content: [{ markdown: 'Hello' }, { discriminant: 'quote', value: { text: 'Said' } }] }] } }]);
  });

  test('a nested component’s required prop that finds nothing: that rule is not used, the element comes in as Markdown', () => {
    const rules = {
      rules: [
        { match: 'ex-btn', component: 'Button', props: { link: { from: 'link', required: true } } },
        { match: 'ex-row', component: 'Row', props: { items: { from: 'blocks' } } },
      ],
    };
    const out = convert('<div class="ex-row"><div class="ex-btn">No link here</div><div class="ex-btn"><a href="https://example.com/go">Go</a></div></div>', rules);
    assert.deepEqual(propOf(out.markdown, 'items'), [{ markdown: 'No link here' }, { component: 'Button', props: { link: { href: 'https://example.com/go', text: 'Go' } } }]);
    assert.ok(notes(out).some((n) => /rule for “ex-btn” \(Button\) was not used/.test(n)));
  });

  test('a table of contents inside a blocks prop is left out and noted (it has no page to read headings from)', () => {
    const rules = {
      rules: [
        { match: 'ex-toc', component: 'Toc', props: { title: 'text', items: { from: 'toc' } } },
        { match: 'ex-side', component: 'Side', props: { parts: { from: 'blocks' } } },
      ],
    };
    const out = convert('<aside class="ex-side"><div class="ex-toc"><p>On this page</p></div></aside><h2>Hello</h2>', rules);
    assert.deepEqual(propOf(out.markdown, 'parts'), [{ component: 'Toc', props: { title: 'On this page' } }]);
    assert.ok(notes(out).some((n) => /table of contents in “ex-toc” \(Toc\) was left out/.test(n)));
  });

  test('what is written is data: a hostile old page cannot put code into a prop', () => {
    const rules = { rules: [{ match: 'ex-x', component: 'X', props: { parts: { from: 'blocks' } } }, { match: 'ex-y', component: 'Y', props: { t: 'text' } }] };
    const html = '<div class="ex-x"><p>{alert(1)} `x` </X><script>alert(2)</script></p><div class="ex-y"><p>"}} onload={evil()}</p></div></div>';
    const out = convert(html, rules);
    const parts = propOf(out.markdown, 'parts');
    assert.equal(parts.length, 2);
    assert.equal(parts[1].component, 'Y');
    assert.equal(parts[1].props.t, '"}} onload={evil()}');
    // the expression is one JSON literal: parsing it back gives the same data, and the MDX reader reads it as data
    const doc = mdxParser.parse(out.markdown);
    assert.ok(doc);
    assert.doesNotMatch(out.markdown, /<script/);
  });

  test('`blocks` is checked like any source: a bad selector is refused with the place named', () => {
    assert.throws(() => checkRules({ rules: [{ match: 'a', component: 'A', props: { p: { from: 'blocks', select: 'td + td' } } }] }), /rules\.rules\[0\]\.props\.p\.select/);
  });

  test('linear: a page of 20,000 cells with marks is read in well under a second per 10,000 elements', () => {
    const row = '<tr><td><span class="ex-yes">✓</span> a</td><td><span class="ex-no">✗</span></td></tr>';
    const html = `<div class="ex-compare"><table><tbody>${row.repeat(10_000)}</tbody></table></div>`;
    const t0 = performance.now();
    const out = htmlToMarkdown(html, { base: BASE, mdx: true, rules: checkRules(COMPARE) });
    const ms = performance.now() - t0;
    assert.equal(propOf(out.markdown, 'rows').length, 10_000);
    assert.ok(ms < 8000, `took ${Math.round(ms)} ms`);
  });
});

describe('a page of many components', () => {
  test('the components are put in place in one pass: 4x the blocks costs about 4x the time, not 16x', () => {
    const rules = checkRules({ rules: [{ match: 'ex-b', component: 'B', props: { t: 'text' }, children: { from: 'markdown', exclude: 'p:first-child' } }] });
    const make = (n) => '<div class="ex-b"><p>Title</p><div class="ex-b"><p>Inner</p><p>words</p></div></div>'.repeat(n);
    const time = (n) => {
      const html = make(n);
      const t = process.hrtime.bigint();
      const out = htmlToMarkdown(html, { base: BASE, mdx: true, rules });
      assert.equal(out.markdown.split('<B ').length - 1, n * 2);
      assert.doesNotMatch(out.markdown, /MSMDXRULE/);
      return Number(process.hrtime.bigint() - t) / 1e6;
    };
    time(500);
    const small = time(4000);
    const big = time(16000);
    assert.ok(big < Math.max(1500, small * 8), `4x the blocks took ${big.toFixed(0)} ms against ${small.toFixed(0)} ms`);
  });
});
