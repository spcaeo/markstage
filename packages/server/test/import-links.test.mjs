// Link rules of the converter (convert/links.mjs, docs/IMPORT.md "Link rules"): internal or external by the site's
// origins; target and rel set, kept or dropped; old internal addresses moved through the redirects or the importer's
// map; tracking query strings kept or taken off. Recorded HTML only, made up for example.com.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mdxParser } from '../../core/src/markdown/mdx.mjs';
import { htmlToMarkdown } from '../src/import/convert/html.mjs';
import { checkRules } from '../src/import/convert/rules.mjs';
import { checkLinks, linkRules } from '../src/import/convert/links.mjs';
import { convertHtml, movedFrom } from '../src/convert.mjs';

const BASE = 'https://www.example.com/blog/a-post/';
const fail = (where, words) => {
  throw new Error(`${where}: ${words}`);
};

const LINKS = {
  origins: ['https://www.example.com', 'https://example.com'],
  internal: { tracking: 'strip', target: false, rel: false },
  external: { target: '_blank', rel: 'noopener noreferrer', tracking: 'keep' },
  trackingParams: ['ref'],
};

describe('link rules', () => {
  test('internal by the origins (www and not), written as a path; tracking taken off; mailto and anchors left alone', () => {
    const out = htmlToMarkdown(
      '<p><a href="https://example.com/about/?utm_source=x&amp;id=4&amp;ref=nav#team">About</a> <a href="/contact/?gclid=1">Contact</a> <a href="https://other.example.org/x/?utm_medium=y">Out</a> <a href="mailto:hi@example.com">Mail</a> <a href="#top">Top</a></p>',
      { base: BASE, rules: checkRules({ links: LINKS }) },
    );
    assert.equal(out.markdown, '[About](/about/?id=4#team) [Contact](/contact/) [Out](https://other.example.org/x/?utm_medium=y) [Mail](mailto:hi@example.com) [Top](#top)');
  });

  test('an internal address whose path starts with two slashes or a backslash stays on the site, as one path', () => {
    const out = htmlToMarkdown('<p><a href="https://www.example.com//attacker.example/x">A</a> <a href="https://www.example.com/\\attacker.example/y">B</a> <a href="https://www.example.com/%2F%2Fattacker.example/z">C</a></p>', { base: BASE, rules: checkRules({ links: LINKS }) });
    assert.equal(out.markdown, '[A](/attacker.example/x) [B](/attacker.example/y) [C](/%2F%2Fattacker.example/z)');
    assert.doesNotMatch(out.markdown, /\]\(\/\//);
  });

  test('a file with only link rules is a rules file; without origins the page’s own origin is the site’s', () => {
    const out = htmlToMarkdown('<p><a href="https://www.example.com/a/">A</a> <a href="https://example.com/b/">B</a></p>', { base: BASE, rules: checkRules({ links: { internal: { path: true } } }) });
    assert.equal(out.markdown, '[A](/a/) [B](https://example.com/b/)');
  });

  test('old internal addresses are moved through the redirects store; the caller’s own mapping still runs after', () => {
    const moved = movedFrom(JSON.stringify({ redirects: [{ from: '/old-page/', to: '/new-page/' }, { from: '/gone/', to: 'https://elsewhere.example.org/' }] }));
    const out = htmlToMarkdown('<p><a href="/old-page/#part">Old</a> <a href="/old-page">No slash</a> <a href="/gone/">Gone</a> <a href="/kept/">Kept</a></p>', {
      base: BASE,
      moved,
      link: (u) => (u.endsWith('/kept/') ? 'https://www.example.com/kept-by-the-importer/' : u),
      rules: checkRules({ links: LINKS }),
    });
    assert.equal(out.markdown, '[Old](/new-page/#part) [No slash](/new-page/) [Gone](/gone/) [Kept](/kept-by-the-importer/)');
  });

  test('`rewrite: false` and `path: false` keep the old address whole', () => {
    const r = checkRules({ links: { internal: { rewrite: false, path: false } } });
    const out = htmlToMarkdown('<p><a href="/old-page/">Old</a></p>', { base: BASE, moved: () => '/new-page/', rules: r });
    assert.equal(out.markdown, '[Old](https://www.example.com/old-page/)');
  });

  test('target and rel go where a link carries them: a link prop and the HTML of a section', () => {
    const rules = {
      links: { ...LINKS, internal: { target: 'keep', rel: 'keep' } },
      rules: [
        { match: 'ex-cta', component: 'Cta', props: { action: 'link', more: 'links' } },
        { match: 'ex-txt', section: 'text', props: { html: 'html' } },
      ],
    };
    const html = '<div class="ex-cta"><a href="https://other.example.org/" target="_self" rel="nofollow">Go</a><a href="/in/" target="_blank" rel="nofollow evil">In</a><a href="/plain/">Plain</a></div>';
    const out = htmlToMarkdown(html, { base: BASE, mdx: true, rules: checkRules(rules) });
    mdxParser.parse(out.markdown);
    assert.match(out.markdown, /action=\{\{"href":"https:\/\/other\.example\.org\/","text":"Go","target":"_blank","rel":"noopener noreferrer"\}\}/);
    assert.match(out.markdown, /\{"href":"\/in\/","text":"In","target":"_blank","rel":"nofollow"\}/, 'kept: only the words the file knows');
    assert.match(out.markdown, /\{"href":"\/plain\/","text":"Plain"\}/);
    const sec = htmlToMarkdown('<div class="ex-txt"><p><a href="https://other.example.org/">Out</a> <a href="/in/" target="_blank">In</a></p></div>', { base: BASE, sections: {}, rules: checkRules(rules) });
    assert.equal(sec.sections[0].value.html, '<p><a href="https://other.example.org/" target="_blank" rel="noopener noreferrer">Out</a> <a href="/in/" target="_blank">In</a></p>');
  });

  test('a Markdown link carries no target or rel (the site’s own Markdown pipeline sets them)', () => {
    const out = htmlToMarkdown('<p><a href="https://other.example.org/" target="_blank">Out</a></p>', { base: BASE, rules: checkRules({ links: LINKS }) });
    assert.equal(out.markdown, '[Out](https://other.example.org/)');
  });

  test('convertHtml takes `redirects` (the store’s text) and `moved` (a map)', async () => {
    const a = await convertHtml('<p><a href="/old-page/">Old</a></p>', { base: BASE, rules: { links: LINKS }, redirects: '{"redirects":[{"from":"/old-page/","to":"/new-page/"}]}' });
    assert.equal(a.markdown, '[Old](/new-page/)');
    const b = await convertHtml('<p><a href="/old-page/">Old</a></p>', { base: BASE, rules: { links: LINKS }, moved: { '/old-page/': '/other/' } });
    assert.equal(b.markdown, '[Old](/other/)');
  });

  test('the rules are checked, with the place named', () => {
    const bad = (links, re) => assert.throws(() => checkRules({ links }), re);
    bad({ origins: ['ftp://example.com'] }, /rules\.links\.origins\[0\]/);
    bad({ internal: { target: '_top' } }, /rules\.links\.internal\.target/);
    bad({ external: { rel: 'noopener javascript:' } }, /rules\.links\.external\.rel: “javascript:” is not a rel word/);
    bad({ external: { rewrite: true } }, /rules\.links\.external\.rewrite/);
    bad({ internal: { tracking: 'some' } }, /rules\.links\.internal\.tracking/);
    bad({ trackingParams: ['a b'] }, /rules\.links\.trackingParams/);
    bad({ other: 1 }, /rules\.links\.other/);
  });

  test('linear on hostile addresses: a long query of many parameters, long paths', () => {
    const r = linkRules(checkLinks({ internal: { tracking: 'strip' }, external: { tracking: 'strip' } }, fail), { base: BASE, moved: () => null });
    const query = Array.from({ length: 50_000 }, (_, i) => (i % 2 ? `utm_x${i}=1` : `k${i}=v`)).join('&');
    let t = performance.now();
    const out = r.href(`https://www.example.com/a/?${query}`);
    assert.ok(performance.now() - t < 2000, `took ${performance.now() - t} ms`);
    assert.equal(new URL(out).searchParams.size, 25_000);
    t = performance.now();
    r.attrs(`https://other.example.org/${'a/'.repeat(100_000)}`, { rel: `${'noopener '.repeat(50_000)}`, target: '_blank' });
    assert.ok(performance.now() - t < 2000);
    t = performance.now();
    const page = `<p>${'<a href="https://other.example.org/?utm_a=1&amp;b=2" rel="nofollow">x</a> '.repeat(20_000)}</p>`;
    htmlToMarkdown(page, { base: BASE, rules: checkRules({ links: LINKS }) });
    assert.ok(performance.now() - t < 8000, `a page of 20,000 links took ${Math.round(performance.now() - t)} ms`);
  });
});
