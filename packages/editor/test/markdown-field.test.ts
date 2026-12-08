// A markdown field typed in place (src/pages/markdown-field.ts; the prose section's body, docs/SECTIONS.md): the markup
// as drawn goes back to Markdown; blocks nobody touched keep their bytes; site paths stay paths; a markdown field is a
// kind the page may bind (frame-fields).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdownOfDrawn } from '../src/pages/markdown-field.ts';
import { frameFieldOk } from '../src/pages/frame-fields.ts';
import { inferField } from '../src/pages/schema.ts';

const was = 'Intro with _emphasis_ and [about us](/about/).\n\n* one\n* two\n\nLast words.';

test('one paragraph edited: only that paragraph changes; the others keep their own spelling', () => {
  const drawn = '<p>Intro with <em>emphasis</em> and <a href="/about/">about us</a>.</p><ul><li>one</li><li>two</li></ul><p>Last words, edited.</p>';
  assert.equal(markdownOfDrawn(drawn, was), 'Intro with _emphasis_ and [about us](/about/).\n\n* one\n* two\n\nLast words, edited.');
});

test('bold, a link to a site path and a heading typed in: Markdown, the path kept a path', () => {
  const drawn = '<h2>New part</h2><p>Read <strong>this</strong> at <a href="/help/?q=1#top">help</a> or <a href="https://example.com/x">there</a>.</p>';
  assert.equal(markdownOfDrawn(drawn, ''), '## New part\n\nRead **this** at [help](/help/?q=1#top) or [there](https://example.com/x).');
});

test('a link to a script is not kept', () => {
  assert.doesNotMatch(markdownOfDrawn('<p><a href="javascript:alert(1)">x</a></p>', ''), /javascript/);
});

test('the page may bind a text field of a section as markdown', () => {
  const data = { sections: [{ discriminant: 'prose', value: { heading: 'H', body: 'Some *text*.' } }] };
  const root = inferField(data);
  assert.equal(frameFieldOk({ path: 'sections.0.value.body', kind: 'markdown' }, root, data, () => false), true);
});
