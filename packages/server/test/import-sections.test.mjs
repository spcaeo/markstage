// A WordPress page as the sections of a JSON page (docs/IMPORT.md "Converter rules": section rules): a rule with
// `section` makes `{discriminant, value}` from the old block, in the order the blocks stood; the text between them is
// one section of the `sections.rest` kind (Markdown or HTML); component rules stay for MDX collections.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { htmlToMarkdown } from '../src/import/convert/html.mjs';
import { htmlOut } from '../src/import/convert/html-out.mjs';
import { parseHtml } from '../src/library/html.mjs';
import { checkRules } from '../src/import/convert/rules.mjs';
import { as, readFile } from './helpers.mjs';
import { fixture, form, importServer, oldFiles } from './site-import.mjs';
import { startWebSite } from './web-site.mjs';

const BASE = 'https://cms.example.com';
const RULES = {
  components: { Callout: { import: '../../components/Callout.astro' } },
  sections: { rest: { section: 'prose', field: 'html', format: 'html' } },
  rules: [
    { match: 'ex-progress', drop: true },
    { match: 'ex-hero', section: 'hero', props: { heading: { from: 'heading', select: 'h1', required: true }, lead: { from: 'text', select: 'p' }, action: { from: 'link', select: '.btn' }, image: 'image' } },
    { match: 'ex-faq', section: 'faq', props: { items: { from: 'qa', question: 'h3', required: true }, intro: { from: 'html', select: '.intro' } } },
    { match: 'ex-note', component: 'Callout', children: { from: 'markdown' } },
  ],
};
const sections = (html, { rules = RULES, ...opts } = {}) => htmlToMarkdown(html, { base: BASE, rules: checkRules(rules), sections: checkRules(rules).sections ?? {}, ...opts });

describe('section rules: an old page as sections', () => {
  const PAGE = `<div class="ex-hero"><h1>Move your data</h1><p>Fast and safe.</p><a class="btn" href="/contact/">Talk to us</a><img src="/img/a.png" alt="A truck"></div><p>An <strong>intro</strong> with a <a href="https://docs.example.com/">link</a>.</p><div class="wrap"><section class="ex-faq"><div class="intro"><p>Common questions.</p></div><h3>Is it safe?</h3><p>Yes.</p><h3>How long?</h3><p>Weeks.</p></section></div><div class="ex-progress"><span>50%</span></div><p>The end.</p>`;

  test('each block is a section, in order; the text between is one rest section each, as HTML', () => {
    const out = sections(PAGE, { image: (u) => `media:${u.split('/').pop()}` });
    assert.equal(out.markdown, '');
    assert.deepEqual(out.sections, [
      { discriminant: 'hero', value: { heading: 'Move your data', lead: 'Fast and safe.', action: { href: `${BASE}/contact/`, text: 'Talk to us' }, image: { src: 'media:a.png', alt: 'A truck' } } },
      { discriminant: 'prose', value: { html: '<p>An <strong>intro</strong> with a <a href="https://docs.example.com/">link</a>.</p>' } },
      { discriminant: 'faq', value: { items: [{ question: 'Is it safe?', answer: 'Yes.' }, { question: 'How long?', answer: 'Weeks.' }], intro: '<p>Common questions.</p>' } },
      { discriminant: 'prose', value: { html: '<p>The end.</p>' } },
    ]);
    assert.deepEqual(out.components, { hero: 1, faq: 1 });
    assert.deepEqual(out.notes.filter((n) => n.kind === 'rule').map((n) => n.text), ['The old block “ex-progress” was left out by the converter rules (it said: “50%”).'], 'the dropped block is said once');
  });

  test('the text between sections as Markdown; with no rest section it is noted, not kept; component rules are not used', () => {
    const md = sections(PAGE, { rules: { ...RULES, sections: { rest: { section: 'prose', field: 'body' } } } });
    assert.deepEqual(md.sections.filter((s) => s.discriminant === 'prose').map((s) => s.value), [{ body: 'An **intro** with a [link](https://docs.example.com/).' }, { body: 'The end.' }]);
    const none = sections(PAGE, { rules: { ...RULES, sections: undefined } });
    assert.deepEqual(none.sections.map((s) => s.discriminant), ['hero', 'faq']);
    assert.equal(none.notes.filter((n) => n.kind === 'rule' && /no section to go in/.test(n.text)).length, 2);
    const note = sections('<div class="ex-note"><p>Careful.</p></div><p>Text.</p>');
    assert.deepEqual(note.sections, [{ discriminant: 'prose', value: { html: '<p>Careful.</p><p>Text.</p>' } }], 'a component rule makes no section: its words stay text');
  });

  test('a rule that finds nothing it requires is not used (noted); the page still comes in as text', () => {
    const out = sections('<div class="ex-hero"><p>No heading here.</p></div>');
    assert.deepEqual(out.sections, [{ discriminant: 'prose', value: { html: '<p>No heading here.</p>' } }]);
    assert.match(out.notes.find((n) => n.kind === 'rule').text, /rule for “ex-hero” \(hero\) was not used: it found no heading/);
  });

  test('the HTML written is only text markup: nothing that runs, no attributes but a link, a picture and a cell span', () => {
    const tree = parseHtml('<div onclick="x()" class="a"><script>alert(1)</script><p style="color:red" onmouseover="y()">Hi <a href="javascript:alert(1)">bad</a> <a href="/ok/" target="_blank" onclick="z()">ok</a><img src="/p.png" alt="P" onerror="q()"><iframe src="https://e.example/"></iframe></p><table><tr><td colspan="2">C</td></tr></table></div>');
    assert.equal(htmlOut(tree, { base: BASE }), `<p>Hi bad <a href="${BASE}/ok/">ok</a><img src="${BASE}/p.png" alt="P"></p><table><tr><td colspan="2">C</td></tr></table>`);
  });

  test('a rules file that is not right is refused naming the place', () => {
    assert.throws(() => checkRules({ rules: [{ match: 'a', section: 'hero', component: 'Hero' }] }), /not both/);
    assert.throws(() => checkRules({ rules: [{ match: 'a', section: 'hero', children: 'markdown' }] }), /a section has no children/);
    assert.throws(() => checkRules({ rules: [{ match: 'a', section: 'bad name' }] }), /rules\.rules\[0\]\.section/);
    assert.throws(() => checkRules({ sections: { rest: { section: 'prose' } }, rules: [] }), /sections\.rest\.field/);
    assert.throws(() => checkRules({ sections: { rest: { section: 'prose', field: 'html', format: 'xml' } }, rules: [] }), /markdown" or "html/);
  });
});

describe('the import: a WordPress page into the sections of a JSON page', () => {
  let fx, srv, site, ed;
  before(async () => {
    site = await startWebSite(oldFiles());
    ({ fx, srv } = await importServer({ outbound: site.outbound }));
    ed = await as(srv, 'editor', { authorSlug: 'alice' });
  });
  after(async () => {
    await srv?.close();
    await site?.close();
  });

  test('the home page, from an export, is the hero, the text between and the FAQ as sections, with their pictures in the library', async () => {
    const base = site.base;
    const content = `<div class="ex-hero"><h1>Move your data</h1><p>Fast and safe.</p><a class="btn" href="${base}/contact-us/">Talk to us</a><img src="${base}/wp-content/uploads/2024/05/truck.jpg" alt="A truck"></div><p>We move <a href="${base}/about-us/">teams</a>.</p><div class="ex-faq"><h3>Is it safe?</h3><p>Yes.</p></div>`;
    const item = `<item><title><![CDATA[Home]]></title><link>${base}/</link><dc:creator><![CDATA[alice]]></dc:creator><content:encoded><![CDATA[${content}]]></content:encoded><excerpt:encoded><![CDATA[]]></excerpt:encoded><wp:post_id>90</wp:post_id><wp:post_date_gmt><![CDATA[2026-03-02 10:00:00]]></wp:post_date_gmt><wp:post_name><![CDATA[home]]></wp:post_name><wp:status><![CDATA[publish]]></wp:status><wp:post_parent>0</wp:post_parent><wp:post_type><![CDATA[page]]></wp:post_type></item>`;
    const wxr = fixture('wordpress.xml', base).replace('</channel>', `${item}\n</channel>`);
    const rules = { sections: { rest: { section: 'prose', field: 'html', format: 'html' } }, rules: RULES.rules.filter((r) => r.section) };
    const f = form({ source: 'wordpress', mapping: { types: { post: 'posts', page: 'pages' } }, rules }, { name: 'site.xml', data: wxr });
    const p = await ed.post('/import/site', f.body, { headers: f.headers });
    assert.equal(p.status, 201, p.text);
    assert.deepEqual(p.json.plan.counts.components, { hero: 1, faq: 1 });
    const r = await ed.post(`/import/${p.json.run.id}/run`, {});
    assert.equal(r.status, 202, r.text);
    await srv.app.jobs.idle();
    const page = JSON.parse(readFile(fx, 'src/content/pages/home.json'));
    assert.deepEqual(page.sections.map((s) => s.discriminant), ['hero', 'prose', 'faq']);
    assert.equal(page.body, undefined, 'the text is in the sections, not also a body');
    assert.equal(page.sections[0].value.heading, 'Move your data');
    assert.deepEqual(page.sections[0].value.action, { href: `${base}/contact-us/`, text: 'Talk to us' });
    assert.match(page.sections[0].value.image.src, /^\/?.*truck.*\.(jpg|png|webp)$|uploads/, JSON.stringify(page.sections[0].value.image));
    assert.doesNotMatch(JSON.stringify(page), /media:/, 'every picture is in its place in the library');
    assert.match(page.sections[1].value.html, /^<p>We move <a href="\/about-us\/">teams<\/a>\.<\/p>$/);
    assert.deepEqual(page.sections[2].value.items, [{ question: 'Is it safe?', answer: 'Yes.' }]);
  });
});
