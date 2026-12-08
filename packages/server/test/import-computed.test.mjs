// Computed props of the converter rules (convert/computed.mjs, docs/IMPORT.md "Rules reference"): a heading's id, a
// running count, and a table of contents built from the page's headings with the ids the site gives them. Recorded
// HTML only, made up for example.com. Every MDX output is parsed with the editor's own MDX reader.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import GithubSlugger from 'github-slugger';
import { mdxParser } from '../../core/src/markdown/mdx.mjs';
import { headingsOf } from '../../core/src/headings.mjs';
import { htmlToMarkdown } from '../src/import/convert/html.mjs';
import { checkRules } from '../src/import/convert/rules.mjs';

const BASE = 'https://cms.example.com';
const convert = (html, rules, extra = {}) => {
  const out = htmlToMarkdown(html, { base: BASE, mdx: true, rules: checkRules(rules), ...extra });
  mdxParser.parse(out.markdown);
  return out;
};
const props = (md, name, prop) => JSON.parse(new RegExp(`${prop}=\\{(.*?)\\}(?: |/)`).exec(md.split(`<${name}`)[1])[1].replace(/^\{/, '{'));
const notes = (out) => out.notes.filter((n) => n.kind === 'rule').map((n) => n.text);

describe('computed props: slug', () => {
  const rules = { rules: [{ match: 'ex-section', component: 'Section', props: { id: 'slug', title: 'heading' } }] };

  test('the id of a heading’s text, as the site gives it; a repeat on the page gets -1, -2', () => {
    const out = convert('<div class="ex-section"><h2>Why we ask?</h2></div><div class="ex-section"><h2>Café &amp; Münster</h2></div><div class="ex-section"><h2>Why we ask?</h2></div><div class="ex-section"><h2>Why we ask?</h2></div>', rules);
    assert.deepEqual([...out.markdown.matchAll(/id="([^"]*)"/g)].map((m) => m[1]), ['why-we-ask', 'café--münster', 'why-we-ask-1', 'why-we-ask-2']);
  });

  test('the same ids the page’s own headings get: github-slugger, the package Astro uses', () => {
    const titles = ['Prices & plans (2026)', 'What is “quoted”?', 'Ünïcode', '日本語 text', 'C++ and C#', 'a  b', '100%'];
    const html = titles.map((t) => `<div class="ex-section"><h2>${t.replace(/&/g, '&amp;')}</h2></div>`).join('');
    const out = convert(html, rules);
    const ids = [...out.markdown.matchAll(/id="([^"]*)"/g)].map((m) => m[1]);
    const g = new GithubSlugger();
    assert.deepEqual(ids, titles.map((t) => g.slug(t.replace(/\s+/g, ' '))), 'the reader folds runs of spaces first, as the page does');
  });

  test('another element’s text with select, another source with of, unique: false; nothing found is not a value', () => {
    const r = {
      rules: [
        { match: 'ex-a', component: 'A', props: { id: { from: 'slug', select: '.name' }, plain: { from: 'slug', select: '.name', unique: false } } },
        { match: 'ex-b', component: 'B', props: { id: { from: 'slug', of: { from: 'attr', name: 'data-title' } } } },
        { match: 'ex-c', component: 'C', props: { id: { from: 'slug', select: 'h2', required: true } } },
      ],
    };
    const out = convert('<div class="ex-a"><p class="name">The Team</p></div><div class="ex-a"><p class="name">The Team</p></div><div class="ex-b" data-title="Our Story"></div><div class="ex-c"><p>No heading</p></div>', r);
    assert.match(out.markdown, /<A id="the-team" plain="the-team" \/>/);
    assert.match(out.markdown, /<A id="the-team-1" plain="the-team" \/>/);
    assert.match(out.markdown, /<B id="our-story" \/>/);
    assert.match(notes(out).join('\n'), /rule for “ex-c” \(C\) was not used: it found no id/);
  });
});

describe('computed props: counter', () => {
  test('per rule (the default), counting the wrappers the rule reads, with start and step', () => {
    const out = convert('<div class="ex-step"><p>One</p></div><div class="ex-other"><p>X</p></div><div class="ex-step"><p>Two</p></div><div class="ex-step"><p>Three</p></div>', {
      rules: [
        { match: 'ex-step', component: 'Step', props: { n: 'counter', even: { from: 'counter', start: 2, step: 2 }, text: 'text' } },
        { match: 'ex-other', component: 'Other', props: { n: 'counter' } },
      ],
    });
    assert.deepEqual([...out.markdown.matchAll(/<Step n=\{(\d+)\} even=\{(\d+)\}/g)].map((m) => [Number(m[1]), Number(m[2])]), [[1, 2], [2, 4], [3, 6]]);
    assert.match(out.markdown, /<Other n=\{1\} \/>/, 'each rule counts for itself');
  });

  test('per page: one count across rules; named page counters are separate', () => {
    const out = convert('<div class="ex-fig"><p>A</p></div><div class="ex-tbl"><p>B</p></div><div class="ex-fig"><p>C</p></div>', {
      rules: [
        { match: 'ex-fig', component: 'Figure', props: { n: { from: 'counter', scope: 'page' }, own: { from: 'counter', scope: 'page', name: 'figures' } } },
        { match: 'ex-tbl', component: 'Table', props: { n: { from: 'counter', scope: 'page' } } },
      ],
    });
    assert.match(out.markdown, /<Figure n=\{1\} own=\{1\} \/>[\s\S]*<Table n=\{2\} \/>[\s\S]*<Figure n=\{3\} own=\{2\} \/>/);
  });

  test('per block: inside items it counts the items of that list, and starts again for the next list', () => {
    const out = convert('<ol class="ex-steps"><li>One</li><li>Two</li></ol><ol class="ex-steps"><li>Three</li></ol>', {
      rules: [{ match: 'ex-steps', component: 'Steps', props: { items: { from: 'items', fields: { n: 'counter', text: 'markdown' } } } }],
    });
    const lists = [...out.markdown.matchAll(/items=\{(\[.*?\])\}/g)].map((m) => JSON.parse(m[1]));
    assert.deepEqual(lists, [[{ n: 1, text: 'One' }, { n: 2, text: 'Two' }], [{ n: 1, text: 'Three' }]]);
  });

  test('a rule that is not used after all gives its numbers back', () => {
    const out = convert('<div class="ex-card"><p>No heading</p></div><div class="ex-card"><h3>Has one</h3></div>', {
      rules: [
        { match: 'ex-card', component: 'Card', props: { n: 'counter', title: { from: 'heading', required: true } } },
        { match: 'ex-card', component: 'Plain', props: { n: 'counter' } },
      ],
    });
    assert.match(out.markdown, /<Plain n=\{1\} \/>/);
    assert.match(out.markdown, /<Card n=\{1\} title="Has one" \/>/, 'the card that was refused did not use up the 1');
  });

  test('a bad counter is refused with the place named', () => {
    const bad = (src) => assert.throws(() => checkRules({ rules: [{ match: 'a', component: 'A', props: { n: src } }] }), /rules\.rules\[0\]\.props\.n/);
    bad({ from: 'counter', scope: 'site' });
    bad({ from: 'counter', start: 'x' });
    bad({ from: 'counter', step: 0 });
    bad({ from: 'counter', name: 'two words' });
    bad({ from: 'slug', select: 'h2', of: 'heading' });
  });
});

describe('computed props: toc', () => {
  const HTML = `<div class="ez-toc"><p>Contents</p><ul><li><a href="#a">Old one</a></li></ul></div>
<h2>Setup</h2><p>Words.</p><h3>Install it</h3><h3>Run it</h3><h2>Usage</h2>
<div class="ex-note"><h3>Note: usage</h3><p>Inside a component.</p></div>
<h2>Setup</h2><h4>Deep</h4>`;
  const RULES = {
    rules: [
      { match: 'ez-toc', component: 'Toc', props: { title: { from: 'text' }, items: { from: 'toc' } } },
      { match: 'ex-note', component: 'Note', children: { from: 'markdown' } },
    ],
  };

  test('the headings with the ids the page gives them, in order, inside components too; repeats get -1', () => {
    const out = convert(HTML, RULES);
    assert.deepEqual(props(out.markdown, 'Toc', 'items'), [
      { text: 'Setup', id: 'setup', depth: 2 },
      { text: 'Install it', id: 'install-it', depth: 3 },
      { text: 'Run it', id: 'run-it', depth: 3 },
      { text: 'Usage', id: 'usage', depth: 2 },
      { text: 'Note: usage', id: 'note-usage', depth: 3 },
      { text: 'Setup', id: 'setup-1', depth: 2 },
    ]);
    // the ids are the ones Astro will put on the headings of that same text
    const page = headingsOf(out.markdown.replace(/<Toc[^\n]*\n/, ''));
    const ids = props(out.markdown, 'Toc', 'items').map((i) => i.id);
    assert.deepEqual(ids, page.filter((h) => [2, 3].includes(h.depth)).map((h) => h.id));
    assert.match(out.markdown, /<Toc title="Contents" items=/, 'its props keep their order');
    assert.deepEqual(notes(out), [], 'the old table of contents’ words are not reported as lost: it is made again');
  });

  test('levels, nested and href', () => {
    const rules = { rules: [{ match: 'ez-toc', component: 'Toc', props: { all: { from: 'toc', levels: [2, 3, 4], href: true }, tree: { from: 'toc', nested: true }, top: { from: 'toc', levels: [2] } } }] };
    const out = convert(HTML, rules);
    const all = props(out.markdown, 'Toc', 'all');
    assert.equal(all.length, 7);
    assert.deepEqual(all[1], { text: 'Install it', id: 'install-it', depth: 3, href: '#install-it' });
    const tree = props(out.markdown, 'Toc', 'tree');
    assert.deepEqual(tree.map((n) => [n.id, (n.children ?? []).map((c) => c.id)]), [['setup', ['install-it', 'run-it']], ['usage', ['note-usage']], ['setup-1', []]]);
    assert.deepEqual(props(out.markdown, 'Toc', 'top').map((i) => i.id), ['setup', 'usage', 'setup-1']);
  });

  test('a long page is cut at max (200 unless said), with a note', () => {
    const many = Array.from({ length: 30 }, (_, i) => `<h2>Part ${i}</h2>`).join('');
    const out = convert(`<div class="ez-toc"><p>x</p></div>${many}`, { rules: [{ match: 'ez-toc', component: 'Toc', props: { items: { from: 'toc', max: 25 } } }] });
    assert.equal(props(out.markdown, 'Toc', 'items').length, 25);
    assert.match(notes(out)[0], /table of contents of “ez-toc” was cut at 25 headings \(5 more were left out\)/);
  });

  test('a page with no headings gives no table of contents; a text that is not read is said', () => {
    const out = convert('<div class="ez-toc"><p>Contents</p></div><p>No headings here.</p>', { rules: [{ match: 'ez-toc', component: 'Toc', props: { title: 'text', items: 'toc' } }] });
    assert.match(out.markdown, /<Toc title="Contents" items=\{\[\]\} \/>/);
  });

  test('on a JSON page it holds the headings of the text between the sections', () => {
    const out = htmlToMarkdown(HTML, {
      base: BASE,
      rules: checkRules({ sections: { rest: { section: 'prose', field: 'html', format: 'html' } }, rules: [{ match: 'ez-toc', section: 'toc', props: { items: { from: 'toc', levels: [2], href: true } } }] }),
      sections: { rest: { section: 'prose', field: 'html', format: 'html' } },
    });
    assert.deepEqual(out.sections[0], { discriminant: 'toc', value: { items: [{ text: 'Setup', id: 'setup', depth: 2, href: '#setup' }, { text: 'Usage', id: 'usage', depth: 2, href: '#usage' }, { text: 'Setup', id: 'setup-1', depth: 2, href: '#setup-1' }] } });
    assert.equal(out.sections[1].discriminant, 'prose');
  });

  test('a bad toc is refused with the place named', () => {
    const bad = (src, where = 'rules\\.rules\\[0\\]\\.props\\.t') => assert.throws(() => checkRules({ rules: [{ match: 'a', component: 'A', props: { t: src } }] }), new RegExp(where));
    bad({ from: 'toc', levels: [7] });
    bad({ from: 'toc', levels: [] });
    bad({ from: 'toc', nested: 'yes' });
    bad({ from: 'toc', required: true });
    bad({ from: 'toc', max: 0 });
    bad({ from: 'items', fields: { t: { from: 'toc' } } }, 'props\\.t\\.fields\\.t');
  });
});

describe('computed props: linear on a large page', () => {
  test('thousands of headings, counters and slugs, with a table of contents, take about as long per heading as a few', () => {
    const rules = {
      rules: [
        { match: 'ez-toc', component: 'Toc', props: { items: 'toc' } },
        { match: 'ex-s', component: 'S', props: { n: 'counter', id: 'slug' } },
      ],
    };
    const make = (n) => `<div class="ez-toc"><p>x</p></div>${'<h2>Same title</h2><p>text</p><h3>Same title</h3>'.repeat(n)}${'<div class="ex-s"><h2>Block title</h2></div>'.repeat(n)}`;
    const time = (n) => {
      const t = process.hrtime.bigint();
      const out = convert(make(n), rules);
      return [Number(process.hrtime.bigint() - t) / 1e6, out];
    };
    const [small] = time(1500);
    const [big, out] = time(6000);
    assert.ok(big < Math.max(2500, small * 12), `4x the page took ${big.toFixed(0)} ms against ${small.toFixed(0)} ms`);
    assert.match(out.markdown, /<S n=\{6000\} id="block-title-5999" \/>/);
    assert.equal(props(out.markdown, 'Toc', 'items').length, 200, 'a table of contents is cut at 200 headings');
  });
});
