// The ready-made footer parts in real Astro builds of test/fixtures/footer-site (docs/FOOTER.md):
//   - <BuiltWith />: on by default, a link to the project page in a new tab (rel="noopener", never nofollow), the words
//     from the head settings and, on a page of another locale, from its translation; the switch off draws nothing;
//   - <ReadAs />: one labelled group, "Human" the current choice, "Agent (Markdown)" a link to the Markdown copy the
//     head kit wrote; on a noindex page, the 404 page and a page left out, plain text with its reason; a page whose own
//     head says noindex but whose <ReadAs> was not told gets the plain text from the build; the switch off draws nothing.
//   - the RSS feed: with no feeds in the settings, /rss.xml of the dated posts and its link in every page's head; with
//     feeds false, none (docs/HEAD-KIT.md "Feeds").
// One build with the fixture's settings, one with the settings that turn the parts (and the feed) off.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PROJECT_URL } from '@markstage/core/head';
import markstage from '../src/index.mjs';
import { buildSite } from './build-site.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/footer-site');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-footer-build-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const on = path.join(tmp, 'on');
const off = path.join(tmp, 'off');
const page = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const config = async (file) => ({ ...(await import(path.join(root, 'markstage.config.mjs'))).default, head: { file } });

before(async () => {
  await buildSite({ root, outDir: on, logLevel: 'error', cacheDir: path.join(tmp, 'cache-on') });
  await buildSite({ root, outDir: off, logLevel: 'error', cacheDir: path.join(tmp, 'cache-off'), integrations: [markstage({ config: await config('src/site/head-off.json') })], configFile: false, site: 'https://www.example.com', trailingSlash: 'always' });
}, { timeout: 240_000 });

/** The credit's element and link on a built page, or null. */
const credit = (html) => /<span class="ms-built-with[^"]*">\s*<a ([^>]*)><span class="ms-built-with__text"[^>]*>([^<]*)<\/span><\/a>\s*<\/span>/.exec(html);

test('the credit is on by default: a link to the project page in a new tab, noopener and never nofollow, with the site’s class', () => {
  const html = page(on, 'index.html');
  const m = credit(html);
  assert.ok(m, html.slice(html.indexOf('<footer')));
  assert.match(m[1], new RegExp(`href="${PROJECT_URL.replace(/[.]/g, '\\.')}"`));
  assert.match(m[1], /target="_blank"/);
  assert.match(m[1], /rel="noopener"/);
  assert.doesNotMatch(html, /nofollow/);
  assert.match(html, /class="ms-built-with foot__credit"/, 'the class the site gives it is kept beside its own');
  assert.equal(PROJECT_URL, 'https://spcaeo.github.io/markstage/');
});

test('its words come from the head settings, and a page of another locale shows that locale’s words', () => {
  assert.equal(credit(page(on, 'index.html'))[2], 'Made with Markstage');
  assert.equal(credit(page(on, 'blog/hello/index.html'))[2], 'Made with Markstage');
  assert.equal(credit(page(on, 'fr/index.html'))[2], 'Fait avec Markstage');
});

test('its styles have no weight and no colour of their own: the site’s rules win, through its tokens', () => {
  // a small stylesheet is written into the page itself, a bigger one to _astro/
  const dir = path.join(on, '_astro');
  const css = (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .filter((f) => f.endsWith('.css'))
    .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
    .join('\n');
  const html = page(on, 'index.html');
  const all = `${css}\n${html}`;
  assert.match(all, /:where\(\.ms-built-with__link\)/);
  assert.match(all, /var\(--ms-footer-link,\s*inherit\)/);
  assert.doesNotMatch(all.match(/:where\(\.ms-built-with[^{]*\{[^}]*\}/g)?.join('\n') ?? '', /#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i, 'no colour typed in');
});

test('switched off in the settings, the credit draws nothing on any page', () => {
  for (const rel of ['index.html', 'fr/index.html', 'blog/hello/index.html', '404.html']) {
    const html = page(off, rel);
    assert.equal(credit(html), null, rel);
    assert.doesNotMatch(html, /ms-built-with"/, rel);
  }
});

/** <ReadAs />'s group on a built page: its attributes and inner HTML, or null. */
const readAs = (html) => /<span class="ms-read-as"([^>]*)>([\s\S]*?)<\/span>\s*<span class="ms-built-with/.exec(html) ?? /<span class="ms-read-as"([^>]*)>([\s\S]*?)<\/footer>/.exec(html);
const agentLink = (html) => /<a class="ms-read-as__choice ms-read-as__agent" ([^>]*)><span class="ms-read-as__words"[^>]*>([^<]*)<\/span><\/a>/.exec(html);
const plainAgent = (html) => /<span class="ms-read-as__choice ms-read-as__agent is-none" title="([^"]*)"><span class="ms-read-as__words"[^>]*>([^<]*)<\/span><span class="ms-read-as__why">\. ([^<]*)<\/span><\/span>/.exec(html);

test('Read as: one labelled group, Human the current choice, Agent (Markdown) a link to the copy the build wrote', () => {
  for (const [rel, md] of [
    ['index.html', '/index.md'],
    ['blog/hello/index.html', '/blog/hello.md'],
  ]) {
    const html = page(on, rel);
    const g = readAs(html);
    assert.ok(g, `${rel}: ${html.slice(html.indexOf('<footer'))}`);
    assert.match(g[1], /role="group"/);
    assert.match(g[1], /aria-label="Read as"/);
    assert.match(g[2], /<span class="ms-read-as__label" aria-hidden="true"><span class="ms-read-as__words">Read as<\/span>:<\/span> <span class="ms-read-as__choice ms-read-as__human" aria-current="true">Human<\/span> <span class="ms-read-as__sep" aria-hidden="true">\|<\/span> <a /, 'the words read "Read as: Human | Agent (Markdown)"');
    const a = agentLink(html);
    assert.ok(a, rel);
    assert.match(a[1], new RegExp(`href="${md.replace('.', '\\.')}"`));
    assert.match(a[1], /type="text\/markdown"/);
    assert.equal(a[2], 'Agent (Markdown)');
    assert.ok(fs.existsSync(path.join(on, md)), `${md} is there: the link never points at nothing`);
  }
});

test('Read as on a page of another locale: its words and its own copy', () => {
  const html = page(on, 'fr/index.html');
  assert.match(readAs(html)[1], /aria-label="Lire en"/);
  assert.match(html, /aria-current="true">Humain</);
  // the locale's home page /fr/ has its copy at /fr.md, as every page /a/ has /a.md
  assert.match(agentLink(html)[1], /href="\/fr\.md"/);
  assert.ok(fs.existsSync(path.join(on, 'fr.md')));
});

test('a page with no Markdown copy: the choice is plain text with its reason, as a title and for screen readers', () => {
  for (const rel of ['hidden/index.html', '404.html']) {
    const html = page(on, rel);
    assert.equal(agentLink(html), null, `${rel}: no link`);
    const p = plainAgent(html);
    assert.ok(p, rel);
    assert.deepEqual([p[1], p[2], p[3]], ['This page has no Markdown copy.', 'Agent (Markdown)', 'This page has no Markdown copy.']);
  }
  assert.ok(!fs.existsSync(path.join(on, 'hidden.md')));
});

test('a noindex page whose <ReadAs> was not told: the build makes the link plain text, so it never points at nothing', () => {
  const html = page(on, 'untold/index.html');
  assert.ok(!fs.existsSync(path.join(on, 'untold.md')));
  assert.equal(agentLink(html), null);
  assert.equal(html.includes('data-ms-no-copy'), false);
  const p = plainAgent(html);
  assert.ok(p, html.slice(html.indexOf('<footer')));
  assert.equal(p[1], 'This page has no Markdown copy.');
});

test('the Read as styles: no weight, no colour typed in, 24px tap targets and a focus ring', () => {
  const dir = path.join(on, '_astro');
  const css = [(fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')), page(on, 'index.html')].flat().join('\n');
  const rules = css.match(/:where\([^)]*ms-read-as[^{]*\{[^}]*\}/g)?.join('\n') ?? '';
  const choice = /\.ms-read-as__choice\)\s*\{([^}]*)\}/.exec(rules)?.[1] ?? '';
  assert.match(choice, /min-height:\s*24px/);
  assert.match(choice, /min-width:\s*24px/);
  assert.match(rules, /focus-visible\)\s*\{[^}]*outline:\s*2px solid var\(--ms-footer-focus,\s*currentColor\)/);
  assert.doesNotMatch(rules, /#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
});

test('switched off in the settings, Read as draws nothing on any page', () => {
  for (const rel of ['index.html', 'fr/index.html', 'hidden/index.html', '404.html']) assert.doesNotMatch(page(off, rel), /class="ms-read-as/, rel);
});

test('the automatic feed: no feeds in the settings, so /rss.xml of the dated posts, titled with the site name, linked in every head', () => {
  const rss = page(on, 'rss.xml');
  assert.match(rss, /<title>Example Co<\/title>/);
  assert.match(rss, /<link>https:\/\/www\.example\.com\/blog\/hello\/<\/link>/);
  assert.match(rss, /<atom:link href="https:\/\/www\.example\.com\/rss\.xml" rel="self"/);
  for (const rel of ['index.html', 'blog/hello/index.html']) assert.match(page(on, rel), /<link rel="alternate" type="application\/rss\+xml" title="Example Co" href="https:\/\/www\.example\.com\/rss\.xml"/, rel);
});

test('feeds false: no feed and no link', () => {
  assert.equal(fs.existsSync(path.join(off, 'rss.xml')), false);
  assert.doesNotMatch(page(off, 'index.html'), /application\/rss\+xml/);
});
