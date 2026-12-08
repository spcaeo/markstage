// `markstage check tokens` (docs/DESIGN-TOKENS.md): for a site with `design.tokens`, the colour, font and size pickers
// only reach what the components read from the tokens file. This checks that they do, with four rules:
//   raw         no raw colour or size in a component: a colour (#fff, rgb(), hsl(), oklch(), a colour name) or a length
//               (14px, 1.5rem) typed straight into a component's CSS is invisible to the pickers
//   unknown     every var(--name) names a custom property that is defined somewhere (a var() with a fallback may name
//               one that is not)
//   semantic    every colour in a component token (a custom property a component declares) points at a semantic colour,
//               var(--color-…), or is a color-mix() of one: never a raw colour or a primitive such as --blue-500
//   duplicate   a custom property declared twice in one block (the later silently wins), in a component or a tokens file
// The files are read as text: the <style> blocks and style="" attributes of .astro, .vue and .svelte files, and every
// .css and .scss file. The tokens files themselves are where the values live, so a base token there may hold a raw value;
// only the component tokens in them (named by `componentTokens`, or placed under a `markstage:component-tokens` comment)
// are judged like a component's. A semantic colour is found by following var() chains (--a: var(--b): var(--color-x));
// a chain stops at a token that is not one colour (a shadow or a gradient that holds colours is not a colour).
// Which lengths are checked is a per-property setting (`sizes`). Pure of any Astro: the bin calls it.
import fs from 'node:fs';
import path from 'node:path';

/** The size settings when `sizes` gives none: typography, spacing, borders, radius and shadows are checked, layout is not. */
export const SIZE_DEFAULTS = Object.freeze({
  check: Object.freeze(['font', 'font-size', 'line-height', 'letter-spacing', 'word-spacing', 'text-indent', 'margin*', 'padding*', 'gap', 'row-gap', 'column-gap', 'grid-gap', 'border*', 'box-shadow', 'text-shadow', '--*']),
  ignore: Object.freeze(['width', 'min-width', 'max-width', 'height', 'min-height', 'max-height', 'top', 'left', 'right', 'bottom', 'inset*', 'transform', 'translate', 'flex-basis', 'grid-template*', 'aspect-ratio', 'background-position', 'object-position', 'clip-path']),
});
// In a tokens file, a comment "markstage:component-tokens" (inside /* */) starts a section of component tokens, and
// "markstage:base-tokens" ends it (and a later "markstage:component-tokens" starts another).
export const SECTION_MARK = /\/\*\s*markstage:\s*(component|base)[- ]tokens\s*\*\//gi;
// A comment "markstage:base-block" marks one block as base tokens inside such a section: the next block to open after it
// (or, when its own block closes first, the block it sits in); the section goes on after it (a theme's dark colours).
export const BASE_BLOCK = /^\s*markstage:\s*base[- ]block\s*$/i;
// A comment "markstage:base" at the end of a line marks the declarations on that line as base tokens, in a section of
// component tokens or under a componentTokens prefix: one base line in a theme with a single :root.
export const BASE_LINE = /^\s*markstage:\s*base\s*$/i;
/** How many var() hops a chain may take before the check gives up on it. */
export const MAX_CHAIN = 8;

export const CHECK_DEFAULTS = Object.freeze({
  /** where components live, relative to the site's root */
  include: ['src'],
  /** paths (or folders) left out, relative to the site's root */
  exclude: [],
  /** more files that are token layers like the tokens file (values live there), relative to the site's root */
  tokens: [],
  /** the prefix of a semantic colour; false turns the rule off (a site whose colour tokens have no common prefix) */
  semantic: '--color-',
  /** custom properties in a tokens file that are component tokens, by name prefix ("--card-"): they must point at a semantic
   *  colour like a component's. A section of a tokens file can be marked with a comment instead (see SECTION_MARK). */
  componentTokens: [],
  /** which lengths are checked: true (every property), false (none), or {check, ignore}: lists of property names, where * stands
   *  for any characters ("margin*"). A property is checked when it matches `check` and does not match `ignore`; a custom
   *  property is matched by its full name ("--card-pad"). */
  sizes: SIZE_DEFAULTS,
  /** lengths a component may write (a hairline border) */
  allow: ['0', '1px'],
});

const STYLE_EXT = new Set(['.css', '.scss']);
const MARKUP_EXT = new Set(['.astro', '.vue', '.svelte']);
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.astro', '.astro-cache', 'public']);

const COLOUR_NAMES = new Set(
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(' '),
);
/** Properties whose value may be a colour name (a name elsewhere, such as in font-family, is a word). */
const COLOUR_PROPS = /^(color|background|background-color|background-image|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?|outline(-color)?|fill|stroke|box-shadow|text-shadow|text-decoration(-color)?|caret-color|accent-color|column-rule(-color)?|text-emphasis(-color)?|scrollbar-color|-webkit-text-fill-color|-webkit-text-stroke(-color)?|filter|drop-shadow)$/;
const COLOUR_FN = /\b(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\(/i;
const HEX = /#[0-9a-f]{3,8}\b/i;
const LENGTH = /(?<![\w.#-])[-+]?\d*\.?\d+(px|rem|em|vw|vh|vmin|vmax|dvh|svh|lvh|pt|pc|ch|ex|cm|mm|in)\b/gi;

/** Comments out: every character but a newline becomes a space, so line numbers stay. */
const blank = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
const blankLine = (s) => s.replace(/(^|[^:"'(])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length));
/** Line numbers of a text, found by binary search over its newlines: one pass to index, then a lookup per question. */
const lineIndex = (text) => {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (at) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= at) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
};

/** The CSS inside a file: [{css, line}] (line: where it starts, 1-based). */
export function regionsOf(file, text) {
  const ext = path.extname(file).toLowerCase();
  if (STYLE_EXT.has(ext)) return [{ css: ext === '.scss' ? blankLine(blank(text)) : blank(text), line: 1 }];
  if (!MARKUP_EXT.has(ext)) return [];
  const out = [];
  const lineOf = lineIndex(text);
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const at = m.index + m[0].indexOf('>') + 1;
    out.push({ css: blank(m[1]), line: lineOf(at) });
  }
  // inline style="…" (not style={…}): its declarations as one rule
  for (const m of text.matchAll(/\sstyle\s*=\s*"([^"{}]*)"/gi)) out.push({ css: blank(m[1]), line: lineOf(m.index) });
  return out;
}

/** The declarations of some CSS: [{prop, value, line}], where `line` is counted from the region's start. */
export function declarationsOf(css) {
  const out = [];
  const lineAt = ((lineOf) => (_, i) => lineOf(i))(lineIndex(css));
  for (const m of css.matchAll(/(?<![\w-])(--[\w-]+|[a-z-]+)\s*:\s*([^;{}]+?)\s*(?=;|}|$)/gi)) {
    const prop = m[1];
    const value = m[2];
    // a selector's pseudo-class ("a:hover") ends in "{", so it never gets here; a rule such as "&:not(.x)" would
    if (/^(&|a|button|input|li|p|div|span|html|body|:)$/i.test(prop) && /\)\s*$/.test(value)) continue;
    out.push({ prop: prop.toLowerCase().startsWith('--') ? prop : prop.toLowerCase(), value, line: lineAt(css, m.index) });
  }
  return out;
}

/**
 * Custom properties declared twice in one block of some CSS: [{prop, line, first}] (lines counted from the region's
 * start). The later declaration silently wins, so the first one is dead and anything tuned against it moves. A nested
 * block (@media, a nested rule) is a block of its own: overriding there is how CSS is meant to work. One pass; quoted
 * strings are skipped, so a brace or a semicolon inside one does not end a block.
 */
export function duplicatesOf(css) {
  const out = [];
  const blocks = [new Map()];
  let line = 1;
  let start = 0;
  let startLine = 1;
  const statement = (end) => {
    const m = /^(\s*)(--[\w-]+)\s*:/.exec(css.slice(start, Math.min(end, start + 512)));
    if (!m) return;
    const at = startLine + (m[1].match(/\n/g)?.length ?? 0);
    const seen = blocks.at(-1);
    if (seen.has(m[2])) out.push({ prop: m[2], line: at, first: seen.get(m[2]) });
    else seen.set(m[2], at);
  };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '\n') line++;
    else if (c === '"' || c === "'") {
      for (i++; i < css.length && css[i] !== c; i++) {
        if (css[i] === '\\') i++;
        else if (css[i] === '\n') line++;
      }
    } else if (c === '{' || c === '}' || c === ';') {
      if (c === '{') blocks.push(new Map());
      else {
        statement(i);
        if (c === '}' && blocks.length > 1) blocks.pop();
      }
      start = i + 1;
      startLine = line;
    }
  }
  statement(css.length);
  return out;
}

const withoutQuotes = (v) => v.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""').replace(/url\([^)]*\)/gi, 'url()');

/** The raw colours in a value: the literals, and (for a colour property) the colour names. */
export function rawColours(prop, value) {
  const v = withoutQuotes(value);
  const found = [];
  for (const m of v.matchAll(new RegExp(HEX.source, 'gi'))) found.push(m[0]);
  for (const m of v.matchAll(new RegExp(COLOUR_FN.source, 'gi'))) found.push(`${m[1]}()`);
  if (COLOUR_PROPS.test(prop) || prop.startsWith('--')) {
    // words outside var(), color-mix() keywords and functions
    const bare = v.replace(/var\([^)]*\)/gi, ' ').replace(/color-mix\(\s*in\s+[a-z0-9-]+(\s+(longer|shorter|increasing|decreasing)\s+hue)?\s*,/gi, ' ').replace(/[a-z-]+\(/gi, ' ');
    for (const w of bare.toLowerCase().match(/[a-z]+/g) ?? []) if (COLOUR_NAMES.has(w) && !found.includes(w)) found.push(w);
  }
  return found;
}

/** The raw lengths in a value (not zero, not an allowed one, never inside a string or url()). */
export function rawSizes(value, allow) {
  const v = withoutQuotes(value);
  return [...v.matchAll(LENGTH)].map((m) => m[0]).filter((l) => !allow.includes(l) && !/^[-+]?0*\.?0+(px|rem|em|vw|vh|pt|ch|ex|cm|mm|in|pc|vmin|vmax)$/i.test(l));
}

const COLOUR_TERM = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|var)\(\)|transparent|currentcolor)$/i;

/**
 * Is a value one colour: a literal, a colour function, color-mix(), light-dark(), a colour name or a var()? A shadow
 * (`0 4px 12px rgb(0 0 0 / .1)`), a gradient or a border shorthand holds colours among other parts and is not one.
 * One pass: what is inside brackets is dropped, so only the top-level terms count.
 */
export function oneColour(value) {
  const v = withoutQuotes(value).replace(/!\s*important\s*$/i, '');
  let top = '';
  let depth = 0;
  for (const c of v) {
    if (c === '(') {
      if (depth === 0) top += '(';
      depth++;
    } else if (c === ')') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) top += ')';
    } else if (depth === 0) top += c;
  }
  const terms = top.trim().split(/[\s,]+/).filter(Boolean);
  return terms.length === 1 && (COLOUR_TERM.test(terms[0]) || COLOUR_NAMES.has(terms[0].toLowerCase()));
}

const refsOf = (value) => [...value.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)].map((m) => ({ name: m[1], fallback: Boolean(m[2]) }));

function walk(root, dir, excluded, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const e of entries) {
    if (e.name.startsWith('.') && e.name !== '.') continue;
    const p = path.join(dir, e.name);
    const rel = path.relative(root, p).split(path.sep).join('/');
    if (excluded(rel)) continue;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(root, p, excluded, out);
    } else if (e.isFile() && (STYLE_EXT.has(path.extname(e.name)) || MARKUP_EXT.has(path.extname(e.name)))) out.push(rel);
  }
}

/** Every custom property a text defines (a declaration, an inline style, or setProperty). */
function definedIn(text) {
  const names = new Set();
  for (const m of text.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)) names.add(m[1]);
  for (const m of text.matchAll(/setProperty\(\s*['"`](--[\w-]+)/g)) names.add(m[1]);
  return names;
}
/** A property-name pattern as a test: "margin*" matches margin and margin-top; no other character is special. */
const globTest = (patterns) => {
  const res = patterns.map((g) => new RegExp(`^${g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i'));
  return (name) => res.some((re) => re.test(name));
};

/** `sizes` (true, false or {check, ignore}) as a test of a property name: is its length checked? */
export function sizeTest(sizes) {
  if (sizes === false) return () => false;
  if (sizes === true) return () => true;
  const o = sizes && typeof sizes === 'object' ? sizes : {};
  const check = globTest(o.check ?? SIZE_DEFAULTS.check);
  const ignore = globTest(o.ignore ?? SIZE_DEFAULTS.ignore);
  return (prop) => check(prop) && !ignore(prop);
}

/** Where the component-token sections of a tokens file are: [[markLine, endMarkLine]] (1-based). */
function componentSections(text) {
  const lineOf = lineIndex(text);
  const marks = [...text.matchAll(SECTION_MARK)].map((m) => ({ on: m[1].toLowerCase() === 'component', line: lineOf(m.index) }));
  const out = [];
  let from = null;
  for (const m of marks) {
    if (m.on && from === null) from = m.line;
    else if (!m.on && from !== null) {
      out.push([from, m.line]);
      from = null;
    }
  }
  if (from !== null) out.push([from, Infinity]);
  return out;
}

/**
 * The base marks of a tokens file: {blocks: [[openLine, closeLine]] marked "markstage:base-block", lines: Set of the lines
 * that end in a "markstage:base" comment} (1-based). One pass over the text: comments and strings are skipped, braces
 * counted, so a "{" in a string or comment does not open a block.
 */
function baseMarks(text) {
  const lineOf = lineIndex(text);
  const out = [];
  const lines = new Set();
  const stack = []; // the open blocks: {line, base}
  let pending = false; // a marker seen: the next block to open is base (or, if its own block closes first, that one)
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) break;
      const body = end - i < 80 ? text.slice(i + 2, end) : '';
      if (BASE_BLOCK.test(body)) pending = true;
      else if (BASE_LINE.test(body)) lines.add(lineOf(i));
      i = end + 1;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      i = j;
    } else if (c === '{') {
      stack.push({ line: lineOf(i), base: pending });
      pending = false;
    } else if (c === '}' && stack.length) {
      const b = stack.pop();
      // a marker with no block after it in this block: this block is the one it marks
      if (pending) b.base = true;
      pending = false;
      if (b.base) out.push([b.line, lineOf(i)]);
    }
  }
  return { blocks: out, lines };
}

/**
 * Follows the var() chain of a custom property until it reaches a semantic colour (a name that starts with `prefix`).
 * Returns null when every colour the chain reaches is semantic (or it reaches no colour at all), else the first failure:
 * {kind: 'end', chain, value} (a raw colour at the end), 'cycle' (it loops) or 'deep' (longer than MAX_CHAIN).
 */
export function followChain(name, defs, prefix, path = []) {
  if (name.startsWith(prefix)) return null;
  if (path.includes(name)) return { kind: 'cycle', chain: [...path, name] };
  if (path.length >= MAX_CHAIN) return { kind: 'deep', chain: [...path, name] };
  const value = defs.get(name);
  if (value === undefined) return null; // not defined: the `unknown` rule says so
  if (!oneColour(value)) return null; // a shadow or a gradient that holds colours is not itself a colour
  const chain = [...path, name];
  const raw = rawColours('color', value);
  if (raw.length) return { kind: 'end', chain, value: raw.join(', ') };
  for (const r of refsOf(value)) {
    const bad = followChain(r.name, defs, prefix, chain);
    if (bad) return bad;
  }
  return null;
}

/** What is wrong with a custom property's colour: [] when it points at a semantic colour. */
function judgeToken(prop, value, defs, o) {
  const colours = rawColours(prop, value);
  if (o.semantic === false) return colours.length ? [{ rule: 'raw', message: `${prop}: ${colours.join(', ')} is a colour typed in a component. Point it at a colour token so the colour pickers reach it.` }] : [];
  const sem = (message) => ({ rule: 'semantic', message });
  if (colours.length) return [sem(`${prop} is the colour ${colours.join(', ')} typed in a component. Point it at a semantic colour: var(${o.semantic}…) or a color-mix() of one.`)];
  const mix = /color-mix\(/i.test(value);
  for (const r of refsOf(value)) {
    const bad = followChain(r.name, defs, o.semantic);
    if (!bad) continue;
    const via = bad.chain.join(' → ');
    if (bad.kind === 'cycle') return [sem(`${prop} uses ${r.name}, whose var() chain loops (${via}), so it never reaches a semantic colour (${o.semantic}…).`)];
    if (bad.kind === 'deep') return [sem(`${prop} uses ${r.name}, whose var() chain is longer than ${MAX_CHAIN} steps (${via}). Point it at var(${o.semantic}…) more directly.`)];
    const verb = mix ? 'mixes in' : 'points at';
    if (bad.chain.length === 1) return [sem(`${prop} ${verb} ${r.name}, which is not a semantic colour (${o.semantic}…). Point it at var(${o.semantic}…) so the colour pickers reach it.`)];
    return [sem(`${prop} ${verb} ${r.name}, which leads (${via}) to ${bad.value}, not to a semantic colour (${o.semantic}…). Point it at var(${o.semantic}…) so the colour pickers reach it.`)];
  }
  return [];
}

/**
 * @param {{root: string, tokens: string, options?: Partial<typeof CHECK_DEFAULTS>}} o
 *   tokens: the tokens file (design.tokens), relative to the root
 * @returns {{problems: {file: string, line: number, rule: 'raw'|'unknown'|'semantic'|'duplicate', message: string}[], files: number, tokens: number}}
 */
export function checkTokens({ root, tokens, options = {} }) {
  const o = { ...CHECK_DEFAULTS, ...options };
  const sizeChecked = sizeTest(o.sizes);
  const tokenFiles = new Set([tokens, ...o.tokens].map((f) => f.replace(/^\.\//, '')));
  const under = (rel, list) => list.some((x) => rel === x.replace(/\/$/, '') || rel.startsWith(`${x.replace(/\/$/, '')}/`));
  const excluded = (rel) => under(rel, o.exclude);
  const files = [];
  for (const dir of o.include) walk(root, path.join(root, dir), excluded, files);
  const problems = [];
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const declsCache = new Map();
  /** [{prop, value, line}] of a file, the line counted in the file */
  const declsOf = (rel, text) => {
    if (!declsCache.has(rel)) declsCache.set(rel, regionsOf(rel, text).flatMap((r) => declarationsOf(r.css).map((d) => ({ ...d, line: r.line + d.line - 1 }))));
    return declsCache.get(rel);
  };

  // the token layers: what each custom property is (a colour is a literal, or a var() of a colour)
  const tokenDefs = new Map();
  const sections = new Map();
  for (const rel of tokenFiles) {
    if (!fs.existsSync(path.join(root, rel))) {
      problems.push({ file: rel, line: 1, rule: 'unknown', message: `The tokens file ${rel} does not exist.` });
      continue;
    }
    const text = read(rel);
    const marks = baseMarks(text);
    sections.set(rel, { component: componentSections(text), base: marks.blocks, baseLines: marks.lines });
    for (const d of declsOf(rel, text)) if (d.prop.startsWith('--') && !tokenDefs.has(d.prop)) tokenDefs.set(d.prop, d.value);
  }

  // everything defined anywhere in the site's code: a var() may name any of it
  const defined = new Set(tokenDefs.keys());
  // a chain may run through a custom property a component declares, too (the token layers come first)
  const allDefs = new Map(tokenDefs);
  const texts = new Map();
  for (const rel of [...new Set([...files, ...tokenFiles])]) {
    if (!fs.existsSync(path.join(root, rel))) continue;
    const text = read(rel);
    texts.set(rel, text);
    for (const n of definedIn(blank(text))) defined.add(n);
    for (const d of declsOf(rel, text)) if (d.prop.startsWith('--') && !allDefs.has(d.prop)) allDefs.set(d.prop, d.value);
  }
  // code outside the checked folders (a script that sets a property) defines too
  for (const dir of ['src']) {
    const more = [];
    const scan = (d) => {
      let es;
      try {
        es = fs.readdirSync(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of es) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) SKIP_DIRS.has(e.name) || scan(p);
        else if (/\.(m?[jt]sx?|astro|vue|svelte)$/.test(e.name)) more.push(p);
      }
    };
    scan(path.join(root, dir));
    for (const p of more) for (const n of definedIn(fs.readFileSync(p, 'utf8'))) defined.add(n);
  }

  const isColour = (value, seen = new Set()) => {
    if (rawColours('color', value).length) return true;
    return refsOf(value).some((r) => {
      if (seen.has(r.name)) return false;
      seen.add(r.name);
      const v = allDefs.get(r.name);
      return v !== undefined && isColour(v, seen);
    });
  };

  /** the rules for one declaration of a component, or of a component token in a tokens file */
  const judge = (rel, d) => {
    const add = (rule, message) => problems.push({ file: rel, line: d.line, rule, message });
    const colours = rawColours(d.prop, d.value);
    if (d.prop.startsWith('--') && (colours.length || (o.semantic !== false && isColour(d.value)))) for (const p of judgeToken(d.prop, d.value, allDefs, o)) add(p.rule, p.message);
    else if (colours.length) add('raw', `${d.prop}: ${colours.join(', ')} is a colour typed in a component. Use a colour token, var(${o.semantic || '--color-'}…), so the colour pickers reach it.`);
    if (sizeChecked(d.prop)) {
      const sizes = rawSizes(d.value, o.allow);
      if (sizes.length) add('raw', `${d.prop}: ${[...new Set(sizes)].join(', ')} is a size typed in a component. Use a size or spacing token, so the size pickers reach it.`);
    }
    for (const r of refsOf(d.value)) if (!r.fallback && !defined.has(r.name)) add('unknown', `${d.prop} uses var(${r.name}), which no stylesheet, token file or script defines.`);
  };

  /** a custom property declared twice in one block: the first is dead, and what was tuned against it moves */
  const duplicates = (rel, text) => {
    for (const r of regionsOf(rel, text)) {
      for (const d of duplicatesOf(r.css)) {
        problems.push({ file: rel, line: r.line + d.line - 1, rule: 'duplicate', message: `${d.prop} is defined twice in one block (first on line ${r.line + d.first - 1}); the later value silently wins. Keep one.` });
      }
    }
  };

  // the tokens files: a base token holds raw values, but a component token in one is judged like a component's
  for (const rel of tokenFiles) {
    if (!texts.has(rel)) continue;
    duplicates(rel, texts.get(rel));
    for (const d of declsOf(rel, texts.get(rel))) {
      if (!d.prop.startsWith('--')) continue;
      const named = o.componentTokens.some((x) => d.prop.startsWith(x));
      const { component, base, baseLines } = sections.get(rel);
      if (baseLines.has(d.line)) continue; // a line marked "markstage:base"
      const placed = component.some(([a, b]) => d.line > a && d.line < b) && !base.some(([a, b]) => d.line >= a && d.line <= b);
      if (named || placed) judge(rel, d);
    }
  }

  let checked = 0;
  for (const rel of files) {
    if (tokenFiles.has(rel)) continue;
    checked++;
    const text = texts.get(rel) ?? read(rel);
    duplicates(rel, text);
    for (const d of declsOf(rel, text)) judge(rel, d);
  }
  return { problems, files: checked, tokens: tokenDefs.size };
}
