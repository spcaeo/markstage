// A new accent colour in src/styles/tokens.css reaches every part of the site. That holds only if no component and no
// stylesheet other than tokens.css writes a colour of its own: not a hex colour, not rgb(), hsl() or the like, not a
// colour name such as white. A glow in the accent is `color-mix(in srgb, var(--accent) 30%, transparent)`; every other
// colour a dark band, the footer, the offer box or the sticky bar needs is a named token (tokens.css, light block and
// dark block). The few lines that cannot use a token are listed in ALLOWED, each with its reason.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildCopy, editFile } from './throwaway.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCANNED = ['src/components', 'src/layouts', 'src/pages', 'src/styles', 'src/scripts'];
const TOKENS = 'src/styles/tokens.css';

// A line (comments already removed) that may hold a raw colour, and why.
const ALLOWED = [
  {
    why: 'a mask only reads the alpha channel of its gradient: the colour never shows, and "black" is the opaque end',
    allow: (line) => /\bmask(-image)?\s*:/.test(line) && /#000\b|\bblack\b/.test(line),
  },
  {
    why: 'a picture inside a CSS data address cannot read a custom property: the white tick drawn on the accent fill of a checked box',
    allow: (line) => /data:image\/svg\+xml/.test(line),
  },
];

const FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const HEX = /#[0-9a-f]{3,8}\b/i;
// colours that are written as names; "transparent" and "currentColor" are not colours of their own
const NAMES = /(?<![-\w.#])(?:white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|gold|navy|teal|aqua|lime|maroon|olive|fuchsia|cyan|magenta|brown|tan|ivory|beige|coral|salmon|crimson|indigo|violet)(?![-\w])/i;

/** The text of a file without its comments. */
function stripComments(text, file) {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  if (!file.endsWith('.css')) out = out.replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  return out;
}

/** The parts of a file where a colour can be written: all of a stylesheet, a component's <style> blocks, style attributes
 *  and SVG colour attributes, and the quoted strings of a script file. Words in the page's text are not colours. */
function colourPlaces(text, file) {
  if (file.endsWith('.css')) return [text];
  if (file.endsWith('.ts') || file.endsWith('.mjs')) return [...text.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
  const places = [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  for (const m of text.matchAll(/\sstyle=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\}|\{'([^']*)'\})/g)) places.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
  for (const m of text.matchAll(/\s(?:fill|stroke|stop-color|flood-color|lighting-color|color)=(?:"([^"]*)"|'([^']*)')/g)) places.push(m[1] ?? m[2]);
  return places;
}

/** Every line of `text` (a whole file) that holds a raw colour and is not on the allow list: ["file:12: line"]. */
export function rawColours(text, file, allowed = ALLOWED) {
  const found = [];
  const clean = stripComments(text, file);
  for (const place of colourPlaces(clean, file)) {
    for (const line of place.split('\n')) {
      if (!(FUNCTION.test(line) || HEX.test(line) || NAMES.test(line))) continue;
      if (allowed.some((a) => a.allow(line))) continue;
      found.push(`${file}: ${line.trim().slice(0, 90)}`);
    }
  }
  return found;
}

function* files(dir) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) yield* files(rel);
    else if (/\.(astro|css|ts|mjs)$/.test(e.name)) yield rel;
  }
}

test('the check can fail: it finds a hex colour, rgb(), a colour name, and leaves tokens, color-mix and the allowed lines', () => {
  const css = '.a { color: #fff; }\n.b { background: rgb(97 97 255 / 0.2); }\n.c { border-color: white; }\n.d { color: var(--ink); background: color-mix(in srgb, var(--accent) 30%, transparent); }\n.e { mask-image: linear-gradient(#000, transparent); }\n/* #123456 in a comment */\n.f { white-space: nowrap; }';
  assert.equal(rawColours(css, 'x.css').length, 3);
  const astro = '<p style="color: #123456">white words</p><svg><path fill="#abcdef" /></svg><style>.a { background: hsl(10 20% 30%); }</style>';
  assert.equal(rawColours(astro, 'x.astro').length, 3);
  assert.deepEqual(rawColours('.a { color: var(--accent-text); }', 'x.css'), []);
});

test('no component and no stylesheet except tokens.css writes a raw colour (an accent change reaches everything)', () => {
  const all = SCANNED.flatMap((d) => [...files(d)]).filter((f) => f !== TOKENS);
  assert.ok(all.length > 80, `the components and styles were found (${all.length})`);
  const found = all.flatMap((f) => rawColours(fs.readFileSync(path.join(root, f), 'utf8'), f));
  assert.deepEqual(found, [], 'use a token from src/styles/tokens.css, or color-mix(in srgb, var(--accent) N%, transparent)');
});

test('the accent colour is written once, in tokens.css, and everything else that is a share of it reads it', () => {
  const tokens = fs.readFileSync(path.join(root, TOKENS), 'utf8');
  const accent = tokens.match(/^\s*--accent:\s*(#[0-9a-f]{6})\s*;/im)?.[1];
  assert.ok(accent, '--accent is a hex colour in tokens.css');
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  // its hex and its rgb() form appear nowhere else in the styles or the components
  const anywhere = SCANNED.flatMap((d) => [...files(d)]).filter((f) => f !== TOKENS);
  const twin = new RegExp(`${accent}|${r}[ ,]+${g}[ ,]+${b}\\b`, 'i');
  assert.deepEqual(anywhere.filter((f) => twin.test(fs.readFileSync(path.join(root, f), 'utf8'))), []);
  // inside tokens.css the shadows and glows are shares of it, not a copy of its numbers
  const copies = tokens.split('\n').filter((l) => new RegExp(`rgb\\(\\s*${r}[ ,]+${g}[ ,]+${b}\\b`).test(l));
  assert.deepEqual(copies, [], 'a glow in tokens.css is color-mix(in srgb, var(--accent) N%, transparent)');
});

test('built with another accent, no page, style or script still holds the old accent (the pictures keep their own colours)', () => {
  const tokens = fs.readFileSync(path.join(root, TOKENS), 'utf8');
  const old = tokens.match(/^\s*--accent:\s*(#[0-9a-f]{6})\s*;/im)[1];
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(old.slice(i, i + 2), 16));
  const copy = buildCopy((dir) => editFile(dir, TOKENS, (text) => text.replace(/^(\s*--accent:\s*)#[0-9a-f]{6}/im, '$1#d6336c')));
  try {
    const stale = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(css|html|js)$/.test(e.name) && new RegExp(`${old}|rgba?\\(\\s*${r}[ ,]+${g}[ ,]+${b}\\b`, 'i').test(fs.readFileSync(p, 'utf8'))) stale.push(path.relative(copy.dist, p));
      }
    };
    walk(copy.dist);
    assert.deepEqual(stale, [], 'the old accent is still written in the build');
    const css = fs.readdirSync(path.join(copy.dist, '_astro')).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(copy.dist, '_astro', f), 'utf8')).join('\n');
    assert.match(css, /--accent:#d6336c/i, 'the new accent is in the build');
  } finally {
    copy.cleanup();
  }
});
