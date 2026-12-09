// The footer parts' data without a build (src/footer/index.mjs, docs/FOOTER.md): markdownPathFor says where the head
// kit writes a page's Markdown copy, or null where it writes none, by the same rules the kit uses; footerFor gives each
// part's words in the page's locale; the build's fix turns <ReadAs />'s link into its plain text (head/rewrite.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { normalizeConfig } from '../src/config.mjs';
import { footerFor, markdownPathFor } from '../src/footer/index.mjs';
import { readAsWithoutCopy } from '../src/head/rewrite.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-footer-data-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const site = (head, more = {}) => {
  const dir = fs.mkdtempSync(path.join(root, 's-'));
  if (head) {
    fs.mkdirSync(path.join(dir, 'src/site'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/site/head.json'), JSON.stringify(head));
  }
  return normalizeConfig({ siteName: 'Example Co', siteUrl: 'https://www.example.com', head: { file: 'src/site/head.json' }, collections: [], ...more }, dir);
};

test('a page’s Markdown copy: /a/ is /a.md, the home page /index.md, encoded for a link', () => {
  const cfg = site(null);
  assert.equal(markdownPathFor(cfg, '/'), '/index.md');
  assert.equal(markdownPathFor(cfg, '/posts/hello/'), '/posts/hello.md');
  assert.equal(markdownPathFor(cfg, '/café/'), '/caf%C3%A9.md');
  assert.equal(markdownPathFor(cfg, '/caf%C3%A9/'), '/caf%C3%A9.md', 'an address already encoded');
});

test('no copy: a site without head, copies off, a 404 page, a path left out, a noindex page', () => {
  assert.equal(markdownPathFor(normalizeConfig({ siteName: 'X', collections: [] }, root), '/a/'), null, 'no head kit: no copies');
  assert.equal(markdownPathFor(site({ markdown: { pages: false } }), '/a/'), null);
  const cfg = site({ markdown: { skip: ['/thanks/', '/private/*'] } });
  for (const p of ['/404/', '/404', '/fr/404/', '/thanks/', '/private/a/', '/private/']) assert.equal(markdownPathFor(cfg, p), null, p);
  assert.equal(markdownPathFor(cfg, '/a/', { status: 404 }), null);
  assert.equal(markdownPathFor(cfg, '/a/', { robots: 'noindex, follow' }), null);
  assert.equal(markdownPathFor(cfg, '/a/', { robots: ['none'] }), null);
  assert.equal(markdownPathFor(cfg, '/a/', { robots: 'index, follow' }), '/a.md');
  // the robots in the page's fields, at the key <Head> reads (seo.robots by default, hreflang.robots when the site sets it)
  assert.equal(markdownPathFor(cfg, '/a/', { data: { seo: { robots: 'noindex' } } }), null);
  assert.equal(markdownPathFor(cfg, '/a/', { entry: { id: 'a', data: { seo: { robots: 'noindex' } } } }), null);
  assert.equal(markdownPathFor(cfg, '/a/', { data: { seo: {} } }), '/a.md');
  const own = site(null, { locales: [{ code: 'en', prefix: '' }], hreflang: { robots: 'meta.robots' } });
  assert.equal(markdownPathFor(own, '/a/', { data: { meta: { robots: 'noindex' } } }), null);
});

test('the words in the page’s locale; a word the translation leaves out is the main one', () => {
  const cfg = site(
    { footer: { readAs: { label: 'Read it as' }, translations: { fr: { readAs: { label: 'Lire en', human: 'Humain' } } } } },
    { locales: [{ code: 'en', prefix: '', default: true }, { code: 'fr', prefix: '/fr' }] },
  );
  assert.deepEqual(footerFor(cfg, '/about/').readAs, { enabled: true, label: 'Read it as', human: 'Human', agent: 'Agent (Markdown)', noCopy: 'This page has no Markdown copy.' });
  assert.deepEqual(footerFor(cfg, '/fr/a-propos/').readAs, { enabled: true, label: 'Lire en', human: 'Humain', agent: 'Agent (Markdown)', noCopy: 'This page has no Markdown copy.' });
  assert.equal(footerFor(cfg, '/fr/').builtWith.text, 'Built with Markstage');
});

test('the build’s fix: only <ReadAs />’s link, made the plain text the component draws, its reason escaped', () => {
  const link = '<a class="ms-read-as__choice ms-read-as__agent" href="/a.md" type="text/markdown" data-ms-no-copy="No copy &amp; no &quot;link&quot;."><span class="ms-read-as__words">Agent (Markdown)</span></a>';
  const other = '<a href="/b.md" data-ms-no-copy="x">Another link</a>';
  const { html, changed } = readAsWithoutCopy(`<p>${link} ${other}</p>`);
  assert.equal(changed, 1);
  assert.equal(html, `<p><span class="ms-read-as__choice ms-read-as__agent is-none" title="No copy &amp; no &quot;link&quot;."><span class="ms-read-as__words">Agent (Markdown)</span><span class="ms-read-as__why">. No copy &amp; no &quot;link&quot;.</span></span> ${other}</p>`);
  assert.deepEqual(readAsWithoutCopy(html), { html, changed: 0 }, 'a second run changes nothing');
});
