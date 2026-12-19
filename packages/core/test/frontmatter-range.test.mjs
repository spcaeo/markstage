// Front matter in every form Astro reads is read and saved in place; what cannot be read is refused, and a second set
// of fields is never written above the first (issue #32).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createConverter, frontmatterAt, hasFrontmatter, bodyOf, readFrontmatter, setFrontmatter, splitFrontmatter } from '../src/index.mjs';

const BOM = '\uFEFF';
const HEAD = '---\ntitle: Winter\ndate: 2026-12-01\n---';
const POST = `${HEAD}\n\nBody.\n`;
const crlf = (s) => s.replace(/\n/g, '\r\n');
const READ = {
  plain: POST,
  'a byte order mark': BOM + POST,
  'a byte order mark, Windows line ends': BOM + crlf(POST),
  'Windows line ends': crlf(POST),
  'the closing line ends the file': HEAD,
  'the closing line ends the file, Windows line ends': BOM + crlf(HEAD),
  'a blank line first': `\n${POST}`,
  'spaces after the dashes': '---  \ntitle: Winter\ndate: 2026-12-01\n--- \n\nBody.\n',
  'a comment first': '---  \n# the fields\ntitle: Winter\ndate: 2026-12-01\n---\n\nBody.\n',
};
const md = createConverter();

for (const [name, text] of Object.entries(READ)) {
  test(`read and saved in place: ${name}`, () => {
    assert.deepEqual(readFrontmatter(text), { title: 'Winter', date: '2026-12-01' });
    assert.ok(hasFrontmatter(text));
    const { frontmatter, body } = splitFrontmatter(text);
    assert.equal(frontmatter + body, text);
    assert.equal(bodyOf(text), body);
    assert.equal(body.trim(), text.includes('Body.') ? 'Body.' : '');
    // the same values, or nothing changed in the canvas: the same bytes
    assert.equal(setFrontmatter(text, { title: 'Winter' }), text);
    assert.equal(md.docToMd(md.mdToDoc(text).doc, text), text);
    // a new title changes the title and nothing else; a new key is one new line
    assert.equal(setFrontmatter(text, { title: 'New' }), text.replace('Winter', 'New'));
    const added = setFrontmatter(text, { draft: true });
    assert.equal(added.replace(/draft: true\r?\n/, ''), text);
    assert.deepEqual(readFrontmatter(added), { title: 'Winter', date: '2026-12-01', draft: true });
    if (text.includes('\r\n')) assert.doesNotMatch(added, /[^\r]\n/, 'every line still ends the Windows way');
  });
}

test('a body added to a file that ended with its closing line starts on a line of its own', () => {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First words.' }] }] };
  assert.equal(md.docToMd(doc, HEAD), `${HEAD}\n\nFirst words.\n`);
});

const REFUSED = {
  'no closing line': '---\ntitle: Winter\n\nBody.\n',
  'a closing line of three dots': '---\ntitle: Winter\n...\n\nBody.\n',
  'a byte order mark and no closing line': `${BOM}---\ntitle: Winter\n\nBody.\n`,
  TOML: '+++\ntitle = "Winter"\n+++\n\nBody.\n',
};
for (const [name, text] of Object.entries(REFUSED)) {
  test(`refused, never written over: ${name}`, () => {
    for (const run of [() => readFrontmatter(text), () => setFrontmatter(text, { title: 'New' })]) assert.throws(run, { code: 'front-matter' });
  });
}

test('three dots with a rule later in the body: refused too', () => {
  const text = '---\ntitle: Winter\n...\n\nBody.\n\n---\n\nMore.\n';
  assert.throws(() => readFrontmatter(text));
  assert.throws(() => setFrontmatter(text, { title: 'New' }));
});

test('a rule in the text is not front matter', () => {
  for (const text of ['Words.\n\n---\n\nMore.\n', '---\n\nWords after a rule.\n', '\n---\n\nBetween two rules.\n\n---\n', '', 'Words.', '+++\n\nWords.\n']) {
    assert.equal(frontmatterAt(text), null, JSON.stringify(text));
    assert.deepEqual(readFrontmatter(text), {});
    assert.ok(setFrontmatter(text, { title: 'New' }).endsWith(text.replace(/^\n/, '')));
  }
});

test('a value that ends in dashes is not the closing line', () => {
  const text = '---\ntitle: Winter ---\ndraft: true\n---\n\nBody.\n';
  assert.equal(setFrontmatter(text, { draft: null }), '---\ntitle: Winter ---\n---\n\nBody.\n');
});

test('a file with no fields gets them after its byte order mark, with its own line ends', () => {
  assert.equal(setFrontmatter(`${BOM}Words.\r\n`, { title: 'New' }), `${BOM}---\r\ntitle: New\r\n---\r\n\r\nWords.\r\n`);
});

test('every form is read the way Astro reads it', async () => {
  const { extractFrontmatter } = await import('@astrojs/internal-helpers/frontmatter');
  for (const [name, text] of Object.entries(READ)) {
    const at = frontmatterAt(text);
    assert.equal(extractFrontmatter(text).trim(), text.slice(at.open, at.close).trim(), name);
  }
});

test('one reader: no other source file looks for the `---` lines itself', () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const own = /\^(?:\\uFEFF\??)?-{3}|startsWith\((['"])---/;
  const found = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(mjs|ts|astro)$/.test(e.name) && e.name !== 'frontmatter-range.mjs' && own.test(fs.readFileSync(p, 'utf8'))) found.push(path.relative(root, p));
    }
  };
  for (const p of ['core', 'server', 'editor', 'astro']) if (fs.existsSync(path.join(root, p, 'src'))) walk(path.join(root, p, 'src'));
  assert.deepEqual(found, [], 'use frontmatterAt, bodyOf or splitFrontmatter from @markstage/core/frontmatter');
});
