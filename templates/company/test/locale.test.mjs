// The regional copies: the British copy of a page reads in British spelling, its internal links stay inside it, its
// language is en-GB, and both copies carry the same hreflang set with x-default at the root. Code is not respelled.
// A fixture site (test/seo-support/fixture.mjs) supplies American spelling and code; the rest is plain functions.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import spellEnGb from '../markstage/spelling-en-gb.ts';
import { finishHtml, localizeHref, respellHtml } from '../src/lib/locale/text.mjs';
import { pickRegion } from '../src/lib/locale/pick.mjs';
import { DEFAULT_LOCALE, i18n, makeI18n } from '../src/lib/seo/i18n.mjs';
import { readPage } from '../src/lib/seo/scan.mjs';
import { REGIONAL, needBritish, needSecondCopy } from './copies.mjs';
import { buildFixture } from './seo-support/fixture.mjs';

// The pure-function tests below use their own two copies, so they hold whatever the site's own list says.
const us = { code: 'en-US', prefix: '', default: true, label: 'United States', variety: 'US', ogLocale: 'en_US', words: 'en', everyPage: true };
const gb = { code: 'en-GB', prefix: '/en-gb', label: 'United Kingdom', variety: 'British', ogLocale: 'en_GB', words: 'en', everyPage: true };
const pair = makeI18n([us, gb], us, []);

describe('the spelling module', () => {
  test('whole words only, with the case kept', () => {
    assert.equal(spellEnGb('Color, color and COLOR'), 'Colour, colour and COLOUR');
    assert.equal(spellEnGb('The organization will organize and prioritize its centers'), 'The organisation will organise and prioritise its centres');
    assert.equal(spellEnGb('colorado, decolor, colorize'), 'colorado, decolor, colorize', 'a word that only contains another is left alone');
    assert.equal(spellEnGb('a color-coded plan, the color\'s hue'), "a colour-coded plan, the colour's hue");
  });
  test('words that are the same, or another word, in British English are left alone', () => {
    assert.equal(spellEnGb('a program, a dialog, a meter, licensing, resize'), 'a program, a dialog, a meter, licensing, resize');
    assert.equal(spellEnGb(''), '');
  });
});

describe('the pass over a regional page', () => {
  const respell = spellEnGb;
  test('code, translate="no", data-no-respell and scripts keep their text; the rest and spoken attributes are respelled', () => {
    const html =
      '<p>color <img alt="a color chart" src="/a.png"></p><pre><code>color: red</code></pre><span translate="no">color <b>color</b></span>' +
      '<div data-no-respell>color</div><script>if (a<b) { color }</script><style>.color{}</style><button aria-label="color">c</button><textarea>color</textarea>after color';
    const out = respellHtml(html, respell);
    assert.match(out, /<p>colour <img alt="a colour chart"/);
    assert.match(out, /<pre><code>color: red<\/code><\/pre>/);
    assert.match(out, /<span translate="no">color <b>color<\/b><\/span>/);
    assert.match(out, /<div data-no-respell>color<\/div>/);
    assert.match(out, /<script>if \(a<b\) \{ color \}<\/script>/);
    assert.match(out, /<style>\.color\{\}<\/style>/);
    assert.match(out, /aria-label="colour"/);
    assert.match(out, /<textarea>color<\/textarea>after colour$/);
  });

  test('internal links move under the copy; query and hash are kept; assets, files, other sites and links inside a copy are not touched', () => {
    const at = (href) => localizeHref(href, gb, pair);
    assert.equal(at('/'), '/en-gb/');
    assert.equal(at('/blog/?page=2#top'), '/en-gb/blog/?page=2#top');
    assert.equal(at('/guides/#x'), '/en-gb/guides/#x');
    assert.equal(at('?q=1'), '?q=1');
    assert.equal(at('#x'), '#x');
    assert.equal(at('/en-gb/guides/'), '/en-gb/guides/');
    for (const same of ['/files/a.pdf', '/rss.xml', '/_astro/x.css', '/fonts/a.woff2', '/okf/index.md', '/markstage/', 'mailto:a@example.org', 'tel:+1', 'https://other.example.org/a/', '//cdn.example.org/a', 'javascript:void(0)', '']) assert.equal(at(same), same, same);
    assert.equal(at('https://www.example.com/blog/'), 'https://www.example.com/en-gb/blog/', 'a full address on this site moves too');
    assert.equal(localizeHref('/blog/', us, pair), '/blog/', 'the default copy is never changed');
  });

  test('finishHtml moves links and leaves data-region-link and the default copy alone', () => {
    const html = '<a href="/x/">a</a> <a data-region-link href="/x/">b</a> <form action="/send/"></form>';
    assert.equal(finishHtml(html, gb, pair, respell), '<a href="/en-gb/x/">a</a> <a data-region-link href="/x/">b</a> <form action="/en-gb/send/"></form>');
    assert.equal(finishHtml(html, us, pair, respell), html);
  });
});

describe('which copies a page has', () => {
  test('every copy lists every copy, then x-default at the root, the same on each', { skip: needSecondCopy }, () => {
    // the site's own list: the root copy, each regional copy, then x-default at the root
    const copies = [DEFAULT_LOCALE, ...REGIONAL];
    const listFor = (path) => [...copies.map((l) => ({ hreflang: l.code, path: l.prefix + path })), { hreflang: 'x-default', path }];
    assert.deepEqual(i18n.alternates('/guides/'), listFor('/guides/'));
    for (const l of REGIONAL) {
      assert.deepEqual(i18n.alternates(`${l.prefix}/guides/`), listFor('/guides/'));
      assert.deepEqual(i18n.alternates(`${l.prefix}/`), listFor('/'));
    }
  });

  test('a translated language has only the pages a group names, joined to the original', () => {
    const fr = { code: 'fr', prefix: '/fr', label: 'Français', ogLocale: 'fr_FR', words: 'fr' };
    const set = makeI18n([us, gb, fr], us, [{ 'en-US': '/about/', fr: '/fr/a-propos/' }]);
    // the group's page: three copies (the British one is derived), seen the same from any of them
    const about = set.alternates('/about/');
    assert.deepEqual(about.map((a) => `${a.hreflang} ${a.path}`), ['en-US /about/', 'en-GB /en-gb/about/', 'fr /fr/a-propos/', 'x-default /about/']);
    assert.deepEqual(set.alternates('/fr/a-propos/'), about);
    assert.deepEqual(set.alternates('/en-gb/about/'), about);
    // a page nobody translated has no French copy, and a French page in no group has no set at all
    assert.deepEqual(set.alternates('/pricing/').map((a) => a.hreflang), ['en-US', 'en-GB', 'x-default']);
    assert.deepEqual(set.alternates('/fr/seulement/'), []);
    assert.equal(set.pathIn('/about/', 'fr'), '/fr/a-propos/');
    assert.equal(set.pathIn('/pricing/', 'fr'), undefined);
    // links on a French page: to a translated page, its translation; otherwise the original
    assert.equal(localizeHref('/about/', fr, set), '/fr/a-propos/');
    assert.equal(localizeHref('/pricing/', fr, set), '/pricing/');
  });
});

describe('the region banner picks a copy from the browser languages', () => {
  const codes = ['en-US', 'en-GB', 'fr'];
  test('an exact language names its copy; the current copy and unknown languages name none', () => {
    assert.equal(pickRegion(['en-GB', 'en'], codes, 'en-US'), 'en-GB');
    assert.equal(pickRegion(['en-gb'], codes, 'en-US'), 'en-GB');
    assert.equal(pickRegion(['en-US'], codes, 'en-GB'), 'en-US');
    assert.equal(pickRegion(['en-GB'], codes, 'en-GB'), null);
    assert.equal(pickRegion(['de', 'fr-CA'], codes, 'en-US'), 'fr');
    assert.equal(pickRegion(['de'], codes, 'en-US'), null);
    assert.equal(pickRegion([], codes, 'en-US'), null);
  });
  test('a language several copies share names none of them', () => {
    assert.equal(pickRegion(['en'], codes, 'en-US'), null);
    assert.equal(pickRegion(['en-AU', 'fr'], codes, 'en-US'), null);
  });
});

describe('the built copies', { skip: needBritish }, () => {
  let site;
  const POST = 'fixture/spelling-demo';
  before(() => {
    site = buildFixture();
  });
  after(() => site?.cleanup());
  const page = (p) => readPage(`${p}/index.html`, site.read(`${p}/index.html`));
  const body = (p) => site.read(`${p}/index.html`).replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');

  test('the British copy says colour, organisation and centre, in the title, the description and the text', () => {
    const us = page(POST);
    const uk = page(`en-gb/${POST}`);
    assert.match(us.title, /color scheme for your organization/);
    assert.match(uk.title, /colour scheme for your organisation/);
    assert.match(uk.description, /centre a plan on one favourite colour/);
    assert.equal(uk.lang, 'en-GB');
    assert.equal(us.lang, 'en-US');
    const text = body(`en-gb/${POST}`);
    assert.match(text, /Pick a favourite colour\. We organise the centre column\./);
    assert.match(text, /<h2 id="a-color-in-code">A colour in code<\/h2>/, 'the heading is respelled, its id (an address) is not');
    assert.doesNotMatch(text.replace(/<pre[\s\S]*?<\/pre>/g, '').replace(/<code>[\s\S]*?<\/code>/g, '').replace(/translate="no"[^<]*<\/span>|data-no-respell[^<]*<\/span>/g, '').replace(/id="[^"]*"|href="[^"]*"/g, ''), /\b(color|organization|center|favorite)\b/i);
    assert.match(body(POST), /Pick a favorite color\. We organize the center column\./, 'the default copy keeps the source spelling');
  });

  test('code, inline code, translate="no" and data-no-respell are left as written', () => {
    const text = body(`en-gb/${POST}`);
    assert.match(text, /<pre[^>]*>[\s\S]*color[\s\S]*<\/pre>/);
    assert.match(text, /<code>color<\/code>/);
    assert.match(text, /<span translate="no">color<\/span>/);
    assert.match(text, /<span data-no-respell>color<\/span>/);
  });

  test('every internal link of the British copy stays inside it, with query and hash kept', () => {
    const uk = page(`en-gb/${POST}`);
    const internal = uk.links.filter((h) => h.startsWith('/'));
    assert.ok(internal.length > 8, 'the page has links to check');
    // kept: a file; a link marked data-region-link; the region picker's link to the other copy (also marked)
    const kept = new Set(['/files/guide.pdf', '/contact/', `/${POST}/`]);
    for (const h of internal) assert.ok(h.startsWith('/en-gb/') || kept.has(h), `${h} is inside the copy`);
    assert.ok(internal.includes('/en-gb/fixture/#color'));
    assert.ok(internal.includes('/en-gb/blog/?page=2#top'));
    assert.ok(internal.includes('/en-gb/fixture/'), 'a link already inside the copy is not moved twice');
    assert.ok(!internal.some((h) => h.includes('/en-gb/en-gb/')));
    assert.ok(uk.links.includes('https://example.org/a/'), 'another site is untouched');
    // the default copy keeps its root links
    assert.ok(page(POST).links.includes('/fixture/#color'));
  });

  test('both copies carry the same hreflang set, with x-default at the root', () => {
    const us = page(POST);
    const uk = page(`en-gb/${POST}`);
    const want = [
      { hreflang: 'en-US', href: 'https://www.example.com/fixture/spelling-demo/' },
      { hreflang: 'en-GB', href: 'https://www.example.com/en-gb/fixture/spelling-demo/' },
      { hreflang: 'x-default', href: 'https://www.example.com/fixture/spelling-demo/' },
    ];
    assert.deepEqual(us.hreflang, want);
    assert.deepEqual(uk.hreflang, want);
    assert.equal(uk.canonical, 'https://www.example.com/en-gb/fixture/spelling-demo/', 'each copy is its own canonical');
    assert.equal(us.canonical, 'https://www.example.com/fixture/spelling-demo/');
  });

  test('the Markdown copy of the British page has the British spelling and keeps code as written', () => {
    const md = site.read(`en-gb/${POST}.md`);
    assert.match(md, /^# Choose a colour scheme for your organisation/);
    assert.match(md, /Pick a favourite colour\./);
    assert.match(md, /`color`/);
  });

  test('the region picker lists both copies with the current one marked, and its links are not moved', () => {
    for (const [p, current] of [[POST, 'en-US'], [`en-gb/${POST}`, 'en-GB']]) {
      const html = site.read(`${p}/index.html`);
      const picker = html.match(/<div[^>]*data-region-select[\s\S]*?<\/ul>/)?.[0] ?? '';
      assert.match(picker, /href="\/fixture\/spelling-demo\/" hreflang="en-US"/);
      assert.match(picker, /href="\/en-gb\/fixture\/spelling-demo\/" hreflang="en-GB"/);
      const marked = picker.match(/<a [^>]*aria-current="true"[^>]*>/g) ?? [];
      assert.equal(marked.length, 1);
      assert.match(marked[0], new RegExp(`hreflang="${current}"`));
    }
  });

  test('the banner is in the page, hidden, with one offer for the other copy and no redirect', () => {
    for (const [p, other] of [[POST, 'en-GB'], [`en-gb/${POST}`, 'en-US']]) {
      const html = site.read(`${p}/index.html`);
      assert.match(html, /<aside class="region-banner[^>]*data-region-banner[^>]* hidden/);
      assert.equal((html.match(/data-region-offer/g) ?? []).length, 1);
      assert.match(html, new RegExp(`data-region-offer data-code="${other}"`));
      assert.doesNotMatch(html, /http-equiv="refresh"/i);
      assert.doesNotMatch(html, /location\.(href|replace|assign)/);
    }
  });
});
