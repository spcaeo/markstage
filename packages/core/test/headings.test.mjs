// Heading ids as Astro gives them (src/headings.mjs): the same package, one slugger per page, in the order they stand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSlugger, headingSlug, headingsOf } from '../src/headings.mjs';

test('one heading: lower case, punctuation gone, spaces to hyphens, letters of any language kept', () => {
  assert.equal(headingSlug('Why we ask?'), 'why-we-ask');
  assert.equal(headingSlug('Prices & plans (2026)'), 'prices--plans-2026');
  assert.equal(headingSlug('Café Münster'), 'café-münster');
  assert.equal(headingSlug('  Spaced  '), '--spaced--');
  assert.equal(headingSlug(''), '');
  assert.equal(headingSlug(undefined), '');
});

test('a page: a repeat gets -1, -2, as on the page', () => {
  const next = createSlugger();
  assert.deepEqual(['Setup', 'Usage', 'Setup', 'Setup', 'Setup 1'].map(next), ['setup', 'usage', 'setup-1', 'setup-2', 'setup-1-1']);
  const other = createSlugger();
  assert.equal(other('Setup'), 'setup', 'a new page starts again');
});

test('the headings of an MDX text, in order, with their ids, inside components, quotes and lists too', () => {
  const mdx = `import X from '../X.astro';

# Guide

## Setup

\`\`\`md
## Not a heading
\`\`\`

<Box>

### Setup with **bold** and \`code\` and [a link](/x/)

</Box>

> ## Quoted

- ## In a list

## Setup
`;
  assert.deepEqual(headingsOf(mdx), [
    { depth: 1, text: 'Guide', id: 'guide' },
    { depth: 2, text: 'Setup', id: 'setup' },
    { depth: 3, text: 'Setup with bold and code and a link', id: 'setup-with-bold-and-code-and-a-link' },
    { depth: 2, text: 'Quoted', id: 'quoted' },
    { depth: 2, text: 'In a list', id: 'in-a-list' },
    { depth: 2, text: 'Setup', id: 'setup-1' },
  ]);
  assert.equal(headingsOf('<Unclosed'), null, 'text that is not MDX is not guessed at');
  assert.deepEqual(headingsOf(''), []);
});
