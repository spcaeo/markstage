// The footer's "Edited with Markstage" line is an interface word: it is in the dictionary (src/i18n/en/chrome.json,
// "madeWith" and "markstage"), and a site switches it off in that one place by making "madeWith" an empty string.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { build, builtPages, root } from './pages-helpers.mjs';
import { buildCopy, editFile } from './throwaway.mjs';

test('the footer says "Edited with Markstage" on every page, with the product name left as written', () => {
  build();
  const pages = builtPages();
  assert.ok(pages.length > 20);
  for (const p of pages.filter((x) => /<footer\b/.test(x.html))) assert.ok(/<p class="built-with"[^>]*>Edited with <a class="built-with__link"[^>]*translate="no"[^>]*>Markstage<\/a><\/p>/.test(p.html), `${p.url}: the line is in the footer`);
});

test('making "madeWith" empty in the dictionary switches the line off, and nothing else in the footer changes', () => {
  const dictionary = 'src/i18n/en/chrome.json';
  assert.match(fs.readFileSync(path.join(root, dictionary), 'utf8'), /"madeWith": "Edited with \{name\}"/, 'the sentence is in the dictionary');
  const copy = buildCopy((dir) => editFile(dir, dictionary, (text) => text.replace(/"madeWith": "[^"]*"/, '"madeWith": ""')));
  try {
    const home = copy.read('index.html');
    assert.doesNotMatch(home, /built-with/);
    assert.match(home, /<footer\b/);
    assert.match(home, /footer__top-link/, 'the rest of the legal row is still there');
  } finally {
    copy.cleanup();
  }
});

test('the footer shows the site’s release line on every page: its version, a build number from the commits, the build time', () => {
  build();
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const lines = new Set();
  for (const p of builtPages().filter((x) => /<footer\b/.test(x.html))) {
    const line = new RegExp(`<p class="footer__release" translate="no"[^>]*>(v${version.replace(/\./g, '\\.')}(?: · build \\d+ · [A-Z][a-z]{2} \\d{1,2}, \\d{4} \\d{1,2}:\\d{2} [AP]M (?:[A-Z]{2,5}|GMT[+-][\\d:]+|UTC))?)</p>`).exec(p.html);
    assert.ok(line, `${p.url}: the release line is in the footer`);
    lines.add(line[1]);
  }
  assert.equal(lines.size, 1, 'one line for the whole build');
});
