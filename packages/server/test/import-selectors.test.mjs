// The selectors of the converter rules (convert/selector.mjs, docs/IMPORT.md "Rules reference"): what they take, what is
// refused (with the part named), how they match over a parsed tree, a rule matched by selector, and that every part of
// it stays linear on hostile input. Recorded HTML only, made up for example.com.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mdxParser } from '../../core/src/markdown/mdx.mjs';
import { parseHtml } from '../src/library/html.mjs';
import { htmlToMarkdown } from '../src/import/convert/html.mjs';
import { checkRules } from '../src/import/convert/rules.mjs';
import { SELECTOR_LIMITS, SelectorError, allMatches, firstMatch, parseSelector } from '../src/import/convert/selector.mjs';

const BASE = 'https://cms.example.com';
const PAGE = `<article class="post">
  <div class="wp-block-buttons"><div class="wp-block-button is-style-outline"><a class="wp-block-button__link" href="/a/" data-kind="primary">Start</a></div></div>
  <p class="lead intro">Lead</p><p>Second</p>
  <ul class="list"><li>One<ul><li>Nested</li></ul></li><li>Two</li><li class="last">Three</li></ul>
  <a href="https://other.example.org/x.pdf" rel="nofollow noopener">Outside</a>
</article>`;
const tree = () => parseHtml(PAGE);
const texts = (nodes) => nodes.map((n) => (n.children ?? []).map((c) => c.text ?? '').join('').trim());

describe('selectors: reading', () => {
  test('what is accepted', () => {
    for (const ok of ['p', '.a', 'p.a.b', '*', '.a .b', '.a > .b', '> p', 'a[href]', 'a[href="/x/"]', "a[href='/x/']", 'a[href=/x/]', 'a[rel~=nofollow]', 'a[href^=https]', 'a[href$=".pdf"]', 'a[href*=example]', 'li:first-child', 'li:last-child', 'h2, h3 , .x > a[href]', 'ul.list li:first-child > a']) {
      assert.doesNotThrow(() => parseSelector(ok), ok);
    }
  });

  test('what is refused names the part that is not supported', () => {
    const refused = [
      ['#top', '#top'],
      ['p + p', '+'],
      ['p ~ p', '~'],
      ['li:nth-child(2)', ':nth-child(2)'],
      ['a:not(.x)', ':not(.x)'],
      ['p::before', '::before'],
      ['a[href|=en]', '|='],
      ['a[href="x" i]', 'i'],
      ['a[href^]', 'use =, ~='],
      ['a[href^=]', 'a value follows'],
      ['.', 'a class name follows'],
      ['a >', 'nothing after it'],
      ['a,', 'nothing after the last comma'],
      ['', 'give a selector'],
      ['a[href="x', 'never closed'],
    ];
    for (const [text, part] of refused) {
      assert.throws(() => parseSelector(text), (e) => e instanceof SelectorError && e.message.includes(part), `${text} -> ${part}`);
    }
    assert.throws(() => parseSelector('a'.repeat(SELECTOR_LIMITS.chars + 1)), /at most 300 characters/);
    assert.throws(() => parseSelector(Array.from({ length: 21 }, () => 'a').join(',')), /at most 20 alternatives/);
    assert.throws(() => parseSelector(Array.from({ length: 31 }, () => 'a').join('>')), /at most 30 parts/);
  });
});

describe('selectors: matching', () => {
  const some = (sel, scope = tree()) => allMatches(scope, parseSelector(sel), { nested: true });

  test('inside, directly inside, several classes, attributes', () => {
    assert.deepEqual(texts(some('.wp-block-button a')), ['Start']);
    assert.deepEqual(texts(some('.wp-block-buttons > a')), [], 'the link is two levels in');
    assert.deepEqual(texts(some('.wp-block-buttons > .wp-block-button > a')), ['Start']);
    assert.deepEqual(texts(some('p.lead.intro')), ['Lead']);
    assert.deepEqual(texts(some('p.lead.other')), []);
    assert.deepEqual(texts(some('a[data-kind=primary]')), ['Start']);
    assert.deepEqual(texts(some('a[rel~=nofollow]')), ['Outside']);
    assert.deepEqual(texts(some('a[rel~=follow]')), [], '~= takes a whole word');
    assert.deepEqual(texts(some('a[href^="https://other."]')), ['Outside']);
    assert.deepEqual(texts(some('a[href$=".pdf"]')), ['Outside']);
    assert.deepEqual(texts(some('a[href*="/a/"]')), ['Start']);
    assert.deepEqual(texts(some('a[href]')), ['Start', 'Outside']);
    assert.deepEqual(texts(some('a[target]')), []);
    assert.deepEqual(texts(some('h2, .lead, a[rel]')), ['Lead', 'Outside']);
  });

  test('a space is any depth, > is the next level, in a chain too', () => {
    assert.deepEqual(texts(some('article .wp-block-button__link')), ['Start']);
    assert.deepEqual(texts(some('article > .wp-block-button__link')), []);
    assert.deepEqual(texts(some('ul li')).length, 4, 'both lists: One, Nested, Two, Three');
    assert.deepEqual(texts(some('ul > li > ul > li')), ['Nested']);
    assert.deepEqual(texts(some('.list > li')).length, 3, 'a child of the list, not the nested one');
    // an ancestor match that is not the direct parent still counts for a space, and a > after it is read from there
    assert.deepEqual(texts(some('article .wp-block-button > a')), ['Start']);
  });

  test(':first-child and :last-child', () => {
    assert.deepEqual(texts(some('.list > li:first-child')), ['One']);
    assert.deepEqual(texts(some('.list > li:last-child')), ['Three']);
    assert.deepEqual(texts(some('li:first-child')), ['One', 'Nested'], 'every first item');
    assert.deepEqual(texts(some('li.last:last-child')), ['Three']);
    assert.deepEqual(texts(some('p:first-child')), [], 'the first element of the article is the buttons');
  });

  test('a leading > is directly inside the block that is read; without it, anywhere inside', () => {
    const [list] = some('.list');
    assert.deepEqual(texts(allMatches(list, parseSelector('> li'), { nested: true })), ['One', 'Two', 'Three']);
    assert.equal(allMatches(list, parseSelector('li'), { nested: true }).length, 4);
    assert.equal(allMatches(list, parseSelector('> ul'), { nested: true }).length, 0);
    assert.equal(allMatches(list, parseSelector('> li > ul'), { nested: true }).length, 1);
    // the block itself is the first level a selector may start from
    assert.equal(allMatches(list, parseSelector('.list li'), { nested: true }).length, 4);
    assert.equal(allMatches(list, parseSelector('.list > li'), { nested: true }).length, 3);
    assert.equal(allMatches(list, parseSelector('.list'), { nested: true }).length, 0, 'but never a result');
  });

  test('the outermost match only, unless asked; the first in document order', () => {
    const t = tree();
    assert.equal(allMatches(t, parseSelector('ul')).length, 1, 'the nested list is inside a match');
    assert.equal(allMatches(t, parseSelector('ul'), { nested: true }).length, 2);
    assert.equal(firstMatch(t, parseSelector('li')).children[0].text, 'One');
    assert.equal(firstMatch(t, parseSelector('table')), null);
  });
});

describe('selectors in rules', () => {
  const RULES = checkRules({
    components: { Button: { import: '../Button.astro' } },
    rules: [
      { match: { selector: '.wp-block-button.is-style-outline' }, component: 'Button', props: { variant: { value: 'outline' }, link: { from: 'link', select: '.wp-block-button a[href]' }, kind: { from: 'attr', select: '.wp-block-button a', name: 'data-kind' } } },
      { match: { selector: 'ul > li:last-child.last' }, component: 'LastItem', props: { text: { from: 'text', select: 'li' } } },
    ],
  });
  const convert = (html, rules = RULES) => {
    const out = htmlToMarkdown(html, { base: BASE, mdx: true, rules });
    mdxParser.parse(out.markdown);
    return out;
  };

  test('select and exclude take the same selectors: a block matched by selector, a link found by a space', () => {
    const out = convert(`<div class="wp-block-buttons"><div class="wp-block-button is-style-outline"><div class="inner"><a href="/go/" data-kind="primary">Go</a></div></div></div>`);
    assert.match(out.markdown, /<Button variant="outline" link=\{\{"href":"https:\/\/cms\.example\.com\/go\/","text":"Go"\}\} kind="primary" \/>/);
    assert.deepEqual(out.components, { Button: 1 });
  });

  test('a rule can match an element with no class at all (a table, a link) and with ancestors', () => {
    const rules = checkRules({ rules: [{ match: { selector: 'section.cards > table' }, component: 'DataTable', props: { rows: { from: 'items', select: 'tr', fields: { name: { from: 'text', select: 'td' } } } } }] });
    const out = convert('<section class="cards"><table><tr><td>Alpha</td></tr><tr><td>Beta</td></tr></table></section><table><tr><td>Gamma</td></tr></table>', rules);
    assert.match(out.markdown, /<DataTable rows=\{\[\{"name":"Alpha"\},\{"name":"Beta"\}\]\} \/>/);
    assert.match(out.markdown, /Gamma/, 'a table outside the section is left to the usual conversion');
    assert.deepEqual(out.components, { DataTable: 1 });
  });

  test('a selector that is not right is refused with the place and the part named', () => {
    assert.throws(() => checkRules({ rules: [{ match: 'a', component: 'A', props: { p: { from: 'text', select: 'div + p' } } }] }), /rules\.rules\[0\]\.props\.p\.select: in “div \+ p”, “\+” is not supported/);
    assert.throws(() => checkRules({ rules: [{ match: { selector: '#hero' }, component: 'A' }] }), /rules\.rules\[0\]\.match\.selector: in “#hero”, “#hero” is not supported/);
    assert.throws(() => checkRules({ rules: [{ match: { selector: 'a', class: 'b' }, component: 'A' }] }), /match\.selector stands alone/);
    assert.throws(() => checkRules({ rules: [{ match: 'a', component: 'A', props: { p: { from: 'qa', question: 'h3:nth-child(2)' } } }] }), /props\.p\.question: in “h3:nth-child\(2\)”/);
  });

  test('a rule matched by selector inside a component’s children still applies (the marks survive the copy)', () => {
    const rules = checkRules({ rules: [{ match: 'box', component: 'Box', children: { from: 'markdown' } }, { match: { selector: 'em.hot' }, component: 'Hot', props: { text: { from: 'text', select: 'em' } } }] });
    const out = convert('<div class="box"><p>Before</p><em class="hot">Fire</em></div>', rules);
    assert.match(out.markdown, /<Box>[\s\S]*<Hot[^>]*\/>[\s\S]*<\/Box>/);
  });
});

/** Time a function: [ms, result]. */
const timed = (fn) => {
  const t = process.hrtime.bigint();
  const r = fn();
  return [Number(process.hrtime.bigint() - t) / 1e6, r];
};

describe('selectors and the rules reading a page: linear on hostile input', () => {
  // each case is run at a size and at four times the size: a linear step takes about four times as long; anything
  // that backs up takes far more. The limit is wide (10x, and a floor in ms) so a slow machine does not fail it.
  const grows = (make, run, { floor = 200 } = {}) => {
    const [small] = timed(() => run(make(20_000)));
    const [big, out] = timed(() => run(make(80_000)));
    assert.ok(big < Math.max(floor, small * 12), `4x the input took ${big.toFixed(0)} ms against ${small.toFixed(0)} ms`);
    return out;
  };

  test('a very wide page, a deep page, and long class and attribute values', () => {
    const sel = parseSelector('.a .b > .c[data-x*=zzz]:last-child, section div.a.b.c.d li > a[href^=http]');
    grows((n) => parseHtml(`<div class="a">${'<div class="b"><span class="c" data-x="y"></span></div>'.repeat(n / 4)}</div>`), (t) => allMatches(t, sel, { nested: true }));
    // nesting beyond the reader's own limit is read flat; the walk still goes once
    grows((n) => parseHtml('<div class="a">'.repeat(n / 10) + 'x'), (t) => allMatches(t, sel, { nested: true }));
    grows((n) => parseHtml(`<p class="${'aaaa '.repeat(n)}b" data-x="${'z'.repeat(n * 4)}">x</p>`), (t) => allMatches(t, parseSelector('p.b[data-x*=y]'), { nested: true }));
  });

  test('selectors that are long or built to make a reader back up', () => {
    grows((n) => '['.repeat(Math.min(n, 280)), (s) => { try { parseSelector(s); } catch { /* refused */ } return 0; }, { floor: 50 });
    for (const hostile of ['a'.repeat(299), `a${'[x=y]'.repeat(59)}`, `${'.a '.repeat(99)}`, `${'a>'.repeat(30)}a`, `a[${'x'.repeat(290)}`, ':'.repeat(299), `a${' '.repeat(290)}b`]) {
      const [ms] = timed(() => {
        try {
          parseSelector(hostile);
        } catch (e) {
          assert.ok(e instanceof SelectorError);
        }
      });
      assert.ok(ms < 50, `${hostile.slice(0, 20)}… took ${ms} ms`);
    }
  });

  test('a rule matched by selector and a class with * over a large page, through the whole converter', () => {
    const rules = checkRules({
      report: ['ex-'],
      rules: [
        { match: { selector: 'div.ex-card > p.t > a[href^=http]:first-child' }, component: 'Card', props: { t: { from: 'text', select: 'a' } } },
        { match: 'ex-*-x-*-y-*-z', component: 'Wild', props: { h: 'heading' } },
        { match: 'ex-box', component: 'Box', props: { items: { from: 'items', select: 'li', fields: { t: 'text' } } } },
      ],
    });
    const make = (n) => `<div class="ex-card"><p class="t"><a href="https://example.com/">Go</a></p></div>`.repeat(n / 40) + `<div class="${'ex-a-x-a-x-a-x-a-x-'.repeat(n / 100)}q">w</div>` + `<ul class="ex-box">${'<li>item</li>'.repeat(n / 40)}</ul>` + '<p class="'.repeat(n / 200) + '<a '.repeat(n / 100) + '<script '.repeat(n / 50);
    const out = grows(make, (html) => htmlToMarkdown(html, { base: BASE, mdx: true, rules }), { floor: 1500 });
    assert.ok(out.components.Card > 0);
  });

  test('the page reader and the converter take pages of unclosed scripts, tags and comments in one pass', () => {
    const pages = {
      'unclosed scripts': (n) => '<script '.repeat(n),
      'scripts with a type': (n) => '<script type='.repeat(n),
      'closed scripts': (n) => '<script>x</script>'.repeat(n),
      'unclosed comments': (n) => '<!--'.repeat(n),
      'tags with no end': (n) => '<a '.repeat(n),
      'JSON-LD openings': (n) => '<script type="application/ld+json">'.repeat(n / 2),
      'unclosed lists': (n) => '<ul><li>'.repeat(n / 4),
    };
    for (const [name, make] of Object.entries(pages)) {
      grows(make, (html) => htmlToMarkdown(html, { base: BASE, mdx: true }), { floor: 1500 });
      assert.ok(name);
    }
  });
});
