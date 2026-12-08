// Leaving a part of a page out of the Markdown copy (docs/HEAD-KIT.md "Leaving a part out of the copy"): an element with
// data-md-skip, and everything in it, is in no Markdown copy, no OKF file and not in llms-full.txt. An <aside> is not
// left out by default: a callout is often one, and its words are content.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { normalizeConfig } from '@markstage/core/site-config';
import { buildHead } from '../src/head/index.mjs';
import { pageMarkdown } from '../src/head/markdown.mjs';
import { SITE, doc } from './head-fixtures.mjs';

const render = (body) => pageMarkdown({ path: '/t/', title: 'T', canonical: `${SITE}/t/`, description: '', html: doc({ body }) }, { siteUrl: SITE });

test('an element with data-md-skip is left out with everything in it, in the main content', () => {
  const t = render(
    '<h1>T</h1><p>Kept words.</p>' +
      '<aside data-md-skip class="card"><h2>Side card</h2><p>Call us <a href="/contact/">now</a>.</p></aside>' +
      '<div class="share" data-md-skip="true"><ul><li><a href="https://x.example/share">Share on X</a></li></ul></div>' +
      '<p>More kept words.</p>',
  );
  assert.match(t, /Kept words\.\n\nMore kept words\./);
  assert.doesNotMatch(t, /Side card|Call us|contact|Share on X/);
});

test('it works on any tag, inline too, and inside a list or a table', () => {
  const t = render('<h1>T</h1><p>One <span data-md-skip>(hidden)</span>two.</p><ul><li>A</li><li data-md-skip>B</li></ul><table><tr><th>H</th><th data-md-skip>Skipped</th></tr><tr><td>1</td><td data-md-skip>2</td></tr></table>');
  assert.match(t, /One two\./);
  assert.match(t, /- A/);
  assert.doesNotMatch(t, /hidden|B\b|Skipped/);
});

test('data-md-skip="false" skips nothing', () => {
  assert.match(render('<h1>T</h1><p data-md-skip="false">Stays.</p>'), /Stays\./);
});

test('an <aside> inside <main> stays by default (a callout is content); only data-md-skip removes one', () => {
  const t = render('<h1>T</h1><aside role="note"><strong>Try it</strong> Click here.</aside><aside data-md-skip><p>Related links</p></aside>');
  assert.match(t, /Try it/);
  assert.doesNotMatch(t, /Related links/);
});

test('the Markdown copy, the OKF bundle and llms-full.txt all leave it out', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-md-skip-'));
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const out = path.join(tmp, 'dist');
  fs.mkdirSync(path.join(out, 'a'), { recursive: true });
  fs.writeFileSync(path.join(out, 'a/index.html'), doc({ title: 'Page A', canonical: `${SITE}/a/`, body: '<h1>Page A</h1><p>Real words.</p><aside data-md-skip><p>Secret side card</p></aside>' }));
  fs.writeFileSync(path.join(out, 'index.html'), doc({ title: 'Home', canonical: `${SITE}/`, body: '<h1>Home</h1><p>Welcome.</p>' }));
  const cfg = normalizeConfig({ siteName: 'Example Co', siteUrl: SITE, head: {}, collections: [] }, tmp);
  fs.mkdirSync(path.join(tmp, 'src/site'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src/site/head.json'), JSON.stringify({ markdown: { pages: true, okf: true, llms: true } }));
  await buildHead({ cfg, outDir: out, logger: { info() {}, warn() {} } });
  for (const f of ['a.md', 'okf/a.md', 'llms-full.txt']) {
    const text = fs.readFileSync(path.join(out, f), 'utf8');
    assert.match(text, /Real words\./, f);
    assert.doesNotMatch(text, /Secret side card/, f);
  }
  assert.match(fs.readFileSync(path.join(out, 'a/index.html'), 'utf8'), /Secret side card/, 'the page itself is not changed');
});
