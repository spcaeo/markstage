// `markstage check tokens` (docs/DESIGN-TOKENS.md): for a site with `design.tokens`, the colour, font and size pickers
// only reach what the components read from the tokens file. This checks that they do, with three rules:
//   raw         no raw colour or size in a component: a colour (#fff, rgb(), hsl(), oklch(), a colour name) or a length
//               (14px, 1.5rem) typed straight into a component's CSS is invisible to the pickers
//   unknown     every var(--name) names a custom property that is defined somewhere (a var() with a fallback may name
//               one that is not)
//   semantic    every colour in a component token (a custom property a component declares) points at a semantic colour,
//               var(--color-…), or is a color-mix() of one: never a raw colour or a primitive such as --blue-500
// The files are read as text: the <style> blocks and style="" attributes of .astro, .vue and .svelte files, and every
// .css and .scss file, except the tokens files themselves (where the values live). Pure of any Astro: the bin calls it.
import fs from 'node:fs';
import path from 'node:path';

export const CHECK_DEFAULTS = Object.freeze({
  /** where components live, relative to the site's root */
  include: ['src'],
  /** paths (or folders) left out, relative to the site's root */
  exclude: [],
  /** more files that are token layers like the tokens file (values live there), relative to the site's root */
  tokens: [],
  /** the prefix of a semantic colour; false turns the rule off (a site whose colour tokens have no common prefix) */
  semantic: '--color-',
  /** check lengths too */
  sizes: true,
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
const lineAt = (text, i) => text.slice(0, i).split('\n').length;

/** The CSS inside a file: [{css, line}] (line: where it starts, 1-based). */
export function regionsOf(file, text) {
  const ext = path.extname(file).toLowerCase();
  if (STYLE_EXT.has(ext)) return [{ css: ext === '.scss' ? blankLine(blank(text)) : blank(text), line: 1 }];
  if (!MARKUP_EXT.has(ext)) return [];
  const out = [];
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const at = m.index + m[0].indexOf('>') + 1;
    out.push({ css: blank(m[1]), line: lineAt(text, at) });
  }
  // inline style="…" (not style={…}): its declarations as one rule
  for (const m of text.matchAll(/\sstyle\s*=\s*"([^"{}]*)"/gi)) out.push({ css: blank(m[1]), line: lineAt(text, m.index) });
  return out;
}

/** The declarations of some CSS: [{prop, value, line}], where `line` is counted from the region's start. */
export function declarationsOf(css) {
  const out = [];
  for (const m of css.matchAll(/(?<![\w-])(--[\w-]+|[a-z-]+)\s*:\s*([^;{}]+?)\s*(?=;|}|$)/gi)) {
    const prop = m[1];
    const value = m[2];
    // a selector's pseudo-class ("a:hover") ends in "{", so it never gets here; a rule such as "&:not(.x)" would
    if (/^(&|a|button|input|li|p|div|span|html|body|:)$/i.test(prop) && /\)\s*$/.test(value)) continue;
    out.push({ prop: prop.toLowerCase().startsWith('--') ? prop : prop.toLowerCase(), value, line: lineAt(css, m.index) });
  }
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

/**
 * @param {{root: string, tokens: string, options?: Partial<typeof CHECK_DEFAULTS>}} o
 *   tokens: the tokens file (design.tokens), relative to the root
 * @returns {{problems: {file: string, line: number, rule: 'raw'|'unknown'|'semantic', message: string}[], files: number, tokens: number}}
 */
export function checkTokens({ root, tokens, options = {} }) {
  const o = { ...CHECK_DEFAULTS, ...options };
  const tokenFiles = new Set([tokens, ...o.tokens].map((f) => f.replace(/^\.\//, '')));
  const under = (rel, list) => list.some((x) => rel === x.replace(/\/$/, '') || rel.startsWith(`${x.replace(/\/$/, '')}/`));
  const excluded = (rel) => under(rel, o.exclude);
  const files = [];
  for (const dir of o.include) walk(root, path.join(root, dir), excluded, files);
  const problems = [];
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

  // the token layers: what each custom property is (a colour is a literal, or a var() of a colour)
  const tokenDefs = new Map();
  for (const rel of tokenFiles) {
    if (!fs.existsSync(path.join(root, rel))) {
      problems.push({ file: rel, line: 1, rule: 'unknown', message: `The tokens file ${rel} does not exist.` });
      continue;
    }
    for (const r of regionsOf(rel, read(rel))) for (const d of declarationsOf(r.css)) if (d.prop.startsWith('--') && !tokenDefs.has(d.prop)) tokenDefs.set(d.prop, d.value);
  }
  const isColour = (value, seen = new Set()) => {
    if (rawColours('color', value).length) return true;
    return refsOf(value).some((r) => {
      if (seen.has(r.name)) return false;
      seen.add(r.name);
      const v = tokenDefs.get(r.name);
      return v !== undefined && isColour(v, seen);
    });
  };

  // everything defined anywhere in the site's code: a var() may name any of it
  const defined = new Set(tokenDefs.keys());
  const texts = new Map();
  for (const rel of [...new Set([...files, ...tokenFiles])]) {
    if (!fs.existsSync(path.join(root, rel))) continue;
    const text = read(rel);
    texts.set(rel, text);
    for (const n of definedIn(blank(text))) defined.add(n);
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

  let checked = 0;
  for (const rel of files) {
    if (tokenFiles.has(rel)) continue;
    checked++;
    const text = texts.get(rel) ?? read(rel);
    for (const region of regionsOf(rel, text)) {
      for (const d of declarationsOf(region.css)) {
        const line = region.line + d.line - 1;
        const add = (rule, message) => problems.push({ file: rel, line, rule, message });
        const isToken = d.prop.startsWith('--');
        const colours = rawColours(d.prop, d.value);
        if (isToken && o.semantic === false) {
          // the semantic rule is off: a colour typed into a component token is still a raw colour
          if (colours.length) add('raw', `${d.prop}: ${colours.join(', ')} is a colour typed in a component. Point it at a colour token so the colour pickers reach it.`);
        } else if (isToken && (colours.length || isColour(d.value))) {
          // a component token's colour: a semantic colour, or a color-mix() of one
          const names = refsOf(d.value).map((r) => r.name);
          if (colours.length) add('semantic', `${d.prop} is the colour ${colours.join(', ')} typed in a component. Point it at a semantic colour: var(${o.semantic}…) or a color-mix() of one.`);
          else if (!names.some((n) => n.startsWith(o.semantic))) add('semantic', `${d.prop} points at ${names.join(', ')}, which is not a semantic colour (${o.semantic}…). Point it at var(${o.semantic}…) so the colour pickers reach it.`);
          else if (names.some((n) => !n.startsWith(o.semantic) && isColour(tokenDefs.get(n) ?? ''))) add('semantic', `${d.prop} mixes in ${names.filter((n) => !n.startsWith(o.semantic)).join(', ')}, which is not a semantic colour (${o.semantic}…).`);
        } else if (colours.length) add('raw', `${d.prop}: ${colours.join(', ')} is a colour typed in a component. Use a colour token, var(${o.semantic}…), so the colour pickers reach it.`);
        if (o.sizes) {
          const sizes = rawSizes(d.value, o.allow);
          if (sizes.length) add('raw', `${d.prop}: ${[...new Set(sizes)].join(', ')} is a size typed in a component. Use a size or spacing token, so the size pickers reach it.`);
        }
        for (const r of refsOf(d.value)) if (!r.fallback && !defined.has(r.name)) add('unknown', `${d.prop} uses var(${r.name}), which no stylesheet, token file or script defines.`);
      }
    }
  }
  return { problems, files: checked, tokens: tokenDefs.size };
}
