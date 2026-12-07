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
