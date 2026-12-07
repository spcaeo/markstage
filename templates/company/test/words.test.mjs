// Every visible word comes from the content or from the dictionary (src/i18n/), never from a component or a layout
//. This reads every .astro file of the components, the layouts and the pages and
// finds the words written straight into the markup: text between tags, and the spoken attributes aria-label, title,
// alt and placeholder when they hold plain text. Words from an expression ({t('chrome.skip')}, {item.name}) are fine
// (a word kept in a variable in the frontmatter is not seen: this guards the markup, where words were found before).
// The exception, stated: the style guide pages (src/pages/styleguide/) are demonstrations for looking at, not parts
// of a site, and may hold their own sample words.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOTS = ['src/components', 'src/layouts', 'src/pages'];
const STYLE_GUIDE = /^src\/pages\/styleguide\//;
const SPOKEN = new Set(['aria-label', 'title', 'alt', 'placeholder']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style']);

/** The end of the `{ ... }` that starts at `i` (strings, template strings and comments inside it are skipped). */
function endOfExpression(s, i) {
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === '"' || c === "'" || c === '`') {
      for (k++; k < s.length && s[k] !== c; k++) {
        if (s[k] === '\\') k++;
        else if (c === '`' && s[k] === '$' && s[k + 1] === '{') k = endOfExpression(s, k + 1);
      }
    } else if (c === '/' && s[k + 1] === '*') k = s.indexOf('*/', k + 2) + 1 || s.length;
    else if (c === '/' && s[k + 1] === '/') k = (s.indexOf('\n', k) + 1 || s.length) - 1;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return k;
  }
  return s.length;
}

/** Text and plain attribute values written in the markup of an .astro file: [{ kind, text }]. */
export function writtenWords(source) {
  let s = source.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
  const out = [];
  const flush = (buf) => {
    const text = buf.replace(/&[a-z#0-9]+;/gi, ' ').trim();
    if (/\p{L}{2,}/u.test(text)) out.push({ kind: 'text', text: text.slice(0, 60) });
  };

  // the markup inside a JavaScript expression ({cond && <p>Words</p>}): found where a tag can start
  function inExpression(code) {
    for (let i = 0; i < code.length; i++) {
      const c = code[i];
      if (c === '"' || c === "'" || c === '`') {
        for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++;
      } else if (c === '<' && (/[A-Za-z]/.test(code[i + 1] ?? '') || code[i + 1] === '>')) {
        const before = code.slice(0, i).trimEnd().slice(-1);
        if (before === '' || '(&?:,|>{=;['.includes(before)) i = element(code, i) - 1;
      }
    }
  }

  // an element from `i` (at its "<") to just after its closing tag; returns that index
  function element(src, i) {
    let k = i + 1;
    const nameAt = k;
    while (k < src.length && /[\w.:-]/.test(src[k])) k++;
    const name = src.slice(nameAt, k).toLowerCase();
    // attributes
    for (;;) {
      while (k < src.length && /\s/.test(src[k])) k++;
      if (src[k] === '>' || src.startsWith('/>', k) || k >= src.length) break;
      if (src[k] === '{') {
        k = endOfExpression(src, k) + 1; // {...spread} or {shorthand}
        continue;
      }
      const attrAt = k;
      while (k < src.length && !/[\s=>/]/.test(src[k])) k++;
      const attr = src.slice(attrAt, k).toLowerCase();
      if (src[k] !== '=') continue;
      k++;
      if (src[k] === '"' || src[k] === "'") {
        const end = src.indexOf(src[k], k + 1);
        const value = src.slice(k + 1, end);
        if (SPOKEN.has(attr) && /\p{L}{2,}/u.test(value.replace(/&[a-z#0-9]+;/gi, ' '))) out.push({ kind: attr, text: value.slice(0, 60) });
        k = end + 1;
      } else if (src[k] === '{') {
        const end = endOfExpression(src, k);
        inExpression(src.slice(k + 1, end));
        k = end + 1;
      } else while (k < src.length && !/[\s>]/.test(src[k])) k++;
    }
    if (src.startsWith('/>', k)) return k + 2;
    k++; // the ">"
    if (VOID.has(name)) return k;
    if (RAW.has(name)) {
      const end = src.toLowerCase().indexOf(`</${name}`, k);
      return end < 0 ? src.length : src.indexOf('>', end) + 1;
    }
    return children(src, k);
  }

  // text, elements and expressions until a closing tag (or the end); returns the index after that closing tag
  function children(src, i) {
    let buf = '';
    let k = i;
    while (k < src.length) {
      if (src.startsWith('<!--', k)) {
        k = (src.indexOf('-->', k) + 3) || src.length;
      } else if (src.startsWith('<!', k)) {
        k = (src.indexOf('>', k) + 1) || src.length; // <!doctype html>
      } else if (src.startsWith('</', k)) {
        flush(buf);
        return (src.indexOf('>', k) + 1) || src.length;
      } else if (src[k] === '<' && (/[A-Za-z]/.test(src[k + 1] ?? '') || src[k + 1] === '>')) {
        flush(buf);
        buf = '';
        k = element(src, k);
      } else if (src[k] === '{') {
        flush(buf);
        buf = '';
        const end = endOfExpression(src, k);
        inExpression(src.slice(k + 1, end));
        k = end + 1;
      } else buf += src[k++];
    }
    flush(buf);
    return k;
  }

  // top level: the markup after the frontmatter
  let k = 0;
  while (k < s.length) k = children(s, k);
  return out;
}

function* astroFiles(dir) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) yield* astroFiles(rel);
    else if (e.name.endsWith('.astro')) yield rel;
  }
}

test('the scanner finds plain words and leaves expressions alone (it can fail)', () => {
  const bad = writtenWords(`---\nconst a = 1;\n---\n<p class="x">Hello there</p>\n<button aria-label="Close this">x</button>\n<img alt="A cat" src="a.png" />\n<ul>{items.map((i) => <li>Plain word</li>)}</ul>`);
  assert.deepEqual(bad.map((b) => `${b.kind}:${b.text}`), ['text:Hello there', 'aria-label:Close this', 'alt:A cat', 'text:Plain word']);
  const fine = writtenWords(`---\nconst t = (k) => k;\n---\n<p class="x">{t('chrome.skip')} © 2026 · →</p>\n<button aria-label={t('chrome.close')} title="">{item.name}</button>\n<img alt="" src="a.png" />\n<!-- a comment with words -->\n<style>.a::after { content: 'words' }</style><script>const w = 'words';</script>\n{/* a comment with words */}`);
  assert.deepEqual(fine, []);
});

test('no component, layout or page holds a visible word of its own (the style guide pages are the one exception)', () => {
  const files = ROOTS.flatMap((r) => [...astroFiles(r)]).filter((f) => !STYLE_GUIDE.test(f));
  assert.ok(files.length > 40, `the components were found (${files.length})`);
  const found = files.flatMap((f) => writtenWords(fs.readFileSync(path.join(root, f), 'utf8')).map((w) => `${f}: ${w.kind} "${w.text}"`));
  assert.deepEqual(found, [], 'every visible word comes from the content or from src/i18n/');
});
