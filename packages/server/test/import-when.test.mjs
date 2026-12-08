// Variants by content (convert/when.mjs, docs/IMPORT.md "Variants: a rule that looks inside"): a rule, a variant of a rule
// or a `pick` prop that is used only when the old block says so. Recorded HTML only, made up for example.com.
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

describe('a rule with `when`', () => {
  const rules = {
    rules: [
      { match: 'ex-box', component: 'Warning', when: { text: { startsWith: 'Warning:' } }, children: { from: 'markdown' } },
      { match: 'ex-box', component: 'Note', when: { text: { startsWith: 'note:', ignoreCase: true } }, children: { from: 'markdown' } },
      { match: 'ex-box', component: 'Outline', when: { class: 'is-style-outline' }, children: { from: 'markdown' } },
      { match: 'ex-box', component: 'Picture', when: { has: 'img' }, props: { image: 'image', text: { from: 'markdown', exclude: 'img' } } },
      { match: 'ex-box', component: 'Box', children: { from: 'markdown' } },
    ],
  };

  test('the first rule whose condition holds is used; the rest is the last rule', () => {
    const out = convert(
      [
        '<div class="ex-box"><p>Warning: hot</p></div>',
        '<div class="ex-box"><p>NOTE: remember</p></div>',
        '<div class="ex-box is-style-outline"><p>Plain words</p></div>',
        '<div class="ex-box"><p>Words</p><img src="/a.png" alt="A"></div>',
        '<div class="ex-box"><p>Nothing special</p></div>',
      ].join(''),
      rules,
    );
    assert.deepEqual([...out.markdown.matchAll(/<(Warning|Note|Outline|Picture|Box)\b/g)].map((m) => m[1]), ['Warning', 'Note', 'Outline', 'Picture', 'Box']);
    assert.deepEqual(notes(out), [], 'a rule whose condition does not hold is not an error and says nothing');
    assert.match(out.markdown, /<Picture image=\{\{"src":"https:\/\/cms\.example\.com\/a\.png","alt":"A"\}\} text="Words" \/>/);
  });

  test('text of a part (in), equals, endsWith, contains; attr; count; lacks; "and" in one object, "or" in a list', () => {
    const r = {
      rules: [
        { match: 'ex-c', component: 'A', when: { text: { in: '.title', contains: 'new' } } },
        { match: 'ex-c', component: 'B', when: { attr: { name: 'data-kind', equals: 'wide' } } },
        { match: 'ex-c', component: 'C', when: { count: { select: 'li', min: 3 } } },
        { match: 'ex-c', component: 'D', when: { has: 'a', lacks: '.btn' } },
        { match: 'ex-c', component: 'E', when: [{ text: { equals: 'exactly this' } }, { text: { endsWith: 'the end' } }] },
        { match: 'ex-c', component: 'F' },
      ],
    };
    const kind = (html) => /<([A-F])\b/.exec(convert(html, r).markdown)[1];
    assert.equal(kind('<div class="ex-c"><p class="title">Something new here</p></div>'), 'A');
    assert.equal(kind('<div class="ex-c"><p class="title">Old</p></div>'), 'F');
    assert.equal(kind('<div class="ex-c" data-kind="wide"><p>x</p></div>'), 'B');
    assert.equal(kind('<div class="ex-c"><ul><li>1</li><li>2</li><li>3</li></ul></div>'), 'C');
    assert.equal(kind('<div class="ex-c"><ul><li>1</li><li>2</li></ul></div>'), 'F');
    assert.equal(kind('<div class="ex-c"><p><a href="/x/">link</a></p></div>'), 'D');
    assert.equal(kind('<div class="ex-c"><p><a class="btn" href="/x/">link</a></p></div>'), 'F', 'lacks fails when there is a .btn');
    assert.equal(kind('<div class="ex-c"><p>exactly this</p></div>'), 'E');
    assert.equal(kind('<div class="ex-c"><p>this is the end</p></div>'), 'E');
    assert.equal(kind('<div class="ex-c"><p>Exactly this</p></div>'), 'F', 'case counts unless ignoreCase');
  });

  test('a block matched by selector can have a condition too, and so can drop and keep', () => {
    const r = { rules: [{ match: { selector: 'section > aside' }, component: 'Aside', when: { class: 'wide' }, children: { from: 'markdown' } }, { match: 'ex-x', drop: true, when: { has: 'script, .tracker' } }] };
    const out = convert('<section><aside class="wide"><p>Wide</p></aside><aside><p>Narrow</p></aside></section><div class="ex-x"><p>kept</p></div><div class="ex-x"><span class="tracker"></span><p>gone</p></div>', r);
    assert.equal((out.markdown.match(/<Aside>/g) ?? []).length, 1);
    assert.match(out.markdown, /Narrow/);
    assert.match(out.markdown, /kept/);
    assert.doesNotMatch(out.markdown, /gone/);
  });
});

describe('variants of one rule', () => {
  const rules = {
    components: { Card: { import: '../Card.astro' }, PictureCard: { import: '../PictureCard.astro' } },
    rules: [
      {
        match: 'ex-card',
        component: 'Card',
        props: { title: { from: 'heading', required: true }, text: { from: 'markdown', exclude: 'h3, img' } },
        variants: [
          { when: { has: 'img' }, component: 'PictureCard', props: { image: 'image', variant: { value: 'with-picture' } } },
          { when: { class: 'is-style-outline' }, props: { variant: { value: 'outline' } } },
        ],
      },
    ],
  };

  test('the first variant whose condition holds changes the component and adds props', () => {
    const out = convert(
      '<div class="ex-card"><h3>One</h3><img src="/p.png" alt="P"><p>Words one.</p></div><div class="ex-card is-style-outline"><h3>Two</h3><p>Words two.</p></div><div class="ex-card"><h3>Three</h3><p>Words three.</p></div>',
      rules,
    );
    assert.match(out.markdown, /<PictureCard title="One" text="Words one\." image=\{\{"src":"https:\/\/cms\.example\.com\/p\.png","alt":"P"\}\} variant="with-picture" \/>/);
    assert.match(out.markdown, /<Card title="Two" text="Words two\." variant="outline" \/>/);
    assert.match(out.markdown, /<Card title="Three" text="Words three\." \/>/);
    assert.deepEqual(out.components, { PictureCard: 1, Card: 2 });
    assert.match(out.markdown.split('\n')[0], /^import Card from/);
    assert.match(out.markdown, /import PictureCard from '\.\.\/PictureCard\.astro';/);
  });

  test('a variant can replace a prop of the rule, and the rule’s `required` still applies', () => {
    const r = { rules: [{ match: 'ex-t', component: 'T', props: { size: { value: 'm' }, title: { from: 'heading', required: true } }, variants: [{ when: { class: 'big' }, props: { size: { value: 'l' } } }] }] };
    const out = convert('<div class="ex-t big"><h2>Big</h2></div><div class="ex-t big"><p>no heading</p></div>', r);
    assert.match(out.markdown, /<T size="l" title="Big" \/>/);
    assert.match(notes(out)[0], /rule for “ex-t” \(T\) was not used: it found no title/);
  });

  test('in a JSON page a variant can pick another section', () => {
    const r = { sections: { rest: { section: 'prose', field: 'html', format: 'html' } }, rules: [{ match: 'ex-hero', section: 'hero', props: { title: 'heading' }, variants: [{ when: { has: 'img' }, section: 'heroWithPicture', props: { image: 'image' } }] }] };
    const out = htmlToMarkdown('<div class="ex-hero"><h1>Plain</h1></div><div class="ex-hero"><h1>Pic</h1><img src="/h.png" alt="H"></div>', { base: BASE, rules: checkRules(r), sections: r.sections });
    assert.deepEqual(out.sections.map((s) => s.discriminant), ['hero', 'heroWithPicture']);
    assert.equal(out.sections[1].value.image.alt, 'H');
  });
});

describe('a pick prop', () => {
  const rules = {
    rules: [
      {
        match: 'ex-card',
        component: 'Card',
        props: {
          variant: { from: 'pick', cases: [{ when: { has: 'img' }, value: 'with-picture' }, { when: { class: 'is-style-outline' }, value: 'outline' }], default: 'plain' },
          dense: { from: 'pick', cases: [{ when: { count: { select: 'li', min: 4 } }, value: true }] },
          title: 'heading',
        },
      },
    ],
  };

  test('a value chosen by what is inside, the default when no case holds, nothing when there is no default', () => {
    const out = convert('<div class="ex-card"><h3>A</h3><img src="/p.png"></div><div class="ex-card is-style-outline"><h3>B</h3></div><div class="ex-card"><h3>C</h3><ul><li>1</li><li>2</li><li>3</li><li>4</li></ul></div>', rules);
    assert.match(out.markdown, /<Card variant="with-picture" title="A" \/>/);
    assert.match(out.markdown, /<Card variant="outline" title="B" \/>/);
    assert.match(out.markdown, /<Card variant="plain" dense title="C" \/>/);
  });

  test('inside items, each item is judged by itself', () => {
    const r = { rules: [{ match: 'ex-list', component: 'List', props: { items: { from: 'items', fields: { text: 'text', kind: { from: 'pick', cases: [{ when: { has: 'img' }, value: 'logo' }], default: 'word' } } } } }] };
    const out = convert('<ul class="ex-list"><li><img src="/l.png">Acme</li><li>Words only</li></ul>', r);
    const items = JSON.parse(/items=\{(\[.*\])\}/.exec(out.markdown)[1]);
    assert.deepEqual(items.map((i) => i.kind), ['logo', 'word']);
  });
});

describe('conditions that are not right are refused with the place named', () => {
  const bad = (rule, where) => assert.throws(() => checkRules({ rules: [{ match: 'a', component: 'A', ...rule }] }), new RegExp(where));
  test('each kind of mistake', () => {
    bad({ when: {} }, 'rules\\.rules\\[0\\]\\.when');
    bad({ when: { color: 'red' } }, 'when\\.color');
    bad({ when: { has: 'div + p' } }, 'when\\.has: in “div \\+ p”');
    bad({ when: { text: 'Note:' } }, 'when\\.text');
    bad({ when: { text: { startsWith: 'a', contains: 'b' } } }, 'when\\.text: exactly one');
    bad({ when: { text: { matches: '^Note' } } }, 'when\\.text');
    bad({ when: { text: { startsWith: '^Note:(a+)+$'.repeat(30) } } }, 'when\\.text\\.startsWith');
    bad({ when: { attr: { name: 'Bad Name', equals: 'x' } } }, 'when\\.attr');
    bad({ when: { count: { select: 'li' } } }, 'when\\.count');
    bad({ when: { class: 'two words' } }, 'when\\.class');
    bad({ when: Array.from({ length: 11 }, () => ({ has: 'a' })) }, 'when');
    bad({ variants: [{ component: 'B' }] }, 'variants\\[0\\]');
    bad({ variants: [{ when: { has: 'a' }, section: 'x' }] }, 'variants\\[0\\]\\.section');
    bad({ variants: [{ when: { has: 'a' }, component: 'lower' }] }, 'variants\\[0\\]\\.component');
    bad({ props: { v: { from: 'pick', cases: [] } } }, 'props\\.v');
    bad({ props: { v: { from: 'pick', cases: [{ when: { has: 'a' }, value: { x: 1 } }] } } }, 'props\\.v\\.cases\\[0\\]');
    bad({ props: { v: { from: 'pick', cases: [{ when: { has: 'a' }, value: 'x' }], default: [] } } }, 'props\\.v\\.default');
  });
});

describe('conditions on a large page', () => {
  test('a condition on every wrapper of a big page costs about the same for each', () => {
    const r = checkRules({ rules: [{ match: 'ex-b', component: 'B', when: { has: '.deep', text: { contains: 'zzz' } }, variants: [{ when: { count: { select: 'span', min: 2 } }, props: { n: { value: 1 } } }] }, { match: 'ex-b', component: 'Plain' }] });
    const make = (n) => '<div class="ex-b"><div class="ex-b"><span>a</span><span>b</span></div></div>'.repeat(n) + '<div class="ex-b">'.repeat(60) + '<span class="deep">zzz</span>'.repeat(n / 4);
    const time = (n) => {
      const html = make(n);
      const t = process.hrtime.bigint();
      htmlToMarkdown(html, { base: BASE, mdx: true, rules: r });
      return Number(process.hrtime.bigint() - t) / 1e6;
    };
    const small = time(3000);
    const big = time(12000);
    assert.ok(big < Math.max(1500, small * 12), `4x the page took ${big.toFixed(0)} ms against ${small.toFixed(0)} ms`);
  });
});
