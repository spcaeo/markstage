// HTML from any source (WordPress blocks and the classic editor, Ghost cards, Prismic rich text, each turned into
// HTML first) as clean Markdown, through the Library's tolerant reader and writer (library/html.mjs), so one set of
// rules decides what passes: scripts, styles, forms and SVG are dropped, links keep http(s), mailto, tel or a path.
// Before writing, the tree is tidied: a lazy-loaded image gets its real address, an iframe or a video player becomes a
// link to what it showed (noted), and a source's own cards can be swapped by `transform`. For an MDX collection
// (`mdx`), text is escaped as MDX needs and a site's converter rules (convert/rules.mjs) turn old patterns into
// components, or (for a JSON collection, `sections`) into the sections of a page. Pure.
import { headingsOf } from '@markstage/core/headings';
import { parseHtml, safeUrl, textOf, toMarkdown } from '../../library/html.mjs';
import { htmlOut } from './html-out.mjs';
import { headingsOfTree } from './computed.mjs';
import { importsOf, rulesTransform } from './rules.mjs';
import { linkRules } from './links.mjs';

const PLAYERS = new Set(['iframe', 'video', 'audio', 'embed', 'object']);
const LEFT_OUT = /<(script|style|form|svg|canvas|object|noscript)\b/gi;
const LEFT_WORDS = { script: 'a script', style: 'a style block', form: 'a form', svg: 'an SVG drawing', canvas: 'a canvas', object: 'an embedded object', noscript: 'a noscript block' };

// what a chat assistant leaves in text copied from it: ":contentReference[oaicite:0]{index=0}"
const CITE_LEFTOVER = /\s?:contentReference\[oaicite:\d{1,4}\]\{index=\d{1,4}\}/g;
const ruleMarker = (n) => `MSMDXRULE${n}X`;

const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return 'another site';
  }
};

/** The address an image really shows: a lazy-loading plugin keeps it in data-src (and a placeholder in src). */
function realSrc(attrs) {
  const src = attrs.src ?? '';
  const lazy = attrs['data-src'] || attrs['data-lazy-src'] || attrs['data-original'] || attrs['data-orig-file'];
  if (lazy && (!src || src.startsWith('data:') || /placeholder|blank\.gif|lazy/i.test(src))) return lazy;
  return src;
}

/** The address a player shows: its src, or its first <source>. */
function playerSrc(n) {
  if (n.attrs.src || n.attrs.data) return n.attrs.src || n.attrs.data;
  const s = (n.children ?? []).find((c) => c.tag === 'source' && c.attrs.src);
  return s ? s.attrs.src : '';
}

const linkPara = (href, words) => ({ tag: 'p', attrs: {}, children: [{ tag: 'a', attrs: { href }, children: [{ text: words }] }] });

/** Walk the tree, tidying it in place: lazy images, players as links, a source's cards (transform). */
function tidy(node, { base, note, transform }) {
  const kids = node.children ?? [];
  for (let i = 0; i < kids.length; i++) {
    let c = kids[i];
    if (!c.tag) continue;
    const swapped = transform?.(c, { note });
    if (swapped !== undefined) {
      if (swapped === null) {
        kids.splice(i--, 1);
        continue;
      }
      kids[i] = c = swapped;
    }
    if (c.tag === 'img') {
      c.attrs.src = realSrc(c.attrs);
      continue;
    }
    // a toggle's question (<details><summary>, an FAQ) stays a question: a bold line above its answer
    if (c.tag === 'summary') {
      kids[i] = { tag: 'p', attrs: {}, children: [{ tag: 'strong', attrs: {}, children: c.children ?? [] }] };
      continue;
    }
    if (c.tag === 'details') c.tag = 'div';
    if (PLAYERS.has(c.tag)) {
      const src = safeUrl(playerSrc(c), base);
      const what = c.tag === 'iframe' || c.tag === 'embed' || c.tag === 'object' ? 'embed' : c.tag;
      if (src && /^https?:/.test(src)) {
        note('embed', `An embedded ${what === 'embed' ? 'player' : what} from ${host(src)} is a link now: ${src.slice(0, 200)}`);
        kids[i] = linkPara(src, `${what === 'video' ? 'Video' : what === 'audio' ? 'Audio' : 'Embedded content'}: ${host(src)}`);
      } else {
        note('embed', `An embedded ${what === 'embed' ? 'player' : what} with no address was left out.`);
        kids.splice(i--, 1);
      }
      continue;
    }
    tidy(c, { base, note, transform });
  }
}

const RULE_SPLIT = /(?:<p>)?MSMDXRULE(\d+)X(?:<\/p>)?/;
const RULE_MARK = /MSMDXRULE(\d{1,7})X/g;
const CARD_MARK = /MSMDCARD(\d{1,7})X/g;

/**
 * The rules' pieces put where their markers stand, in one pass: a piece is itself put in place first (a component's
 * children hold the markers of the components inside them). A piece not made yet (a table of contents waiting for the
 * page) keeps its marker; so does a marker inside its own piece. Each piece's text is read once.
 */
function putPieces(text, pieces) {
  const done = new Map();
  const open = new Set();
  const expand = (s) =>
    s.replace(RULE_MARK, (m, d) => {
      const i = Number(d);
      const p = pieces[i];
      if (typeof p !== 'string' || open.has(i)) return m;
      if (!done.has(i)) {
        open.add(i);
        done.set(i, expand(p));
        open.delete(i);
      }
      return done.get(i);
    });
  return expand(text);
}

/**
 * HTML as Markdown: {markdown, notes, components}. `image(url, node)` gives the address an image is written with (a
 * media:<id> token, its URL, or null to leave it out) and may set node.attrs.alt; `link(url)` the address a link is
 * written with. `transform(node, {note})` may return a replacement node, null to drop it, or undefined to leave it.
 * `markdown` are the Markdown pieces the html's MSMDCARD<n>X markers stand for (a Ghost Markdown card), put in place as
 * they are. `mdx`: the text goes into an .mdx file; `rules` (checked by convert/rules.mjs) then turn the wrappers they
 * match into components, with the import lines they need at the top; `components` counts them by name.
 * `sections` ({rest?: {section, field, format}}; a JSON collection): the page's rules (their `section` ones) make
 * `sections: [{discriminant, value}]` in the order the old blocks stood, and what stands between them one section of
 * the `rest` kind (its text as Markdown or HTML under `field`); `markdown` is then empty. Text between sections with
 * no `rest` to take it is noted, not kept.
 */
export function htmlToMarkdown(html, { base, image = (u) => u, link: given = (u) => u, size = null, moved = null, transform, markdown = [], mdx = false, rules = null, sections = null } = {}) {
  // the rules' link rules (convert/links.mjs): tracking taken off and old addresses moved first, then the caller's own
  // mapping (the importer's), then an internal address written as a path; target and rel where a link carries them
  const byLinks = rules?.links ? linkRules(rules.links, { base, moved }) : null;
  const link = byLinks
    ? (u) => {
        const to = given(byLinks.href(u));
        return to === null || to === undefined ? to : byLinks.finish(to);
      }
    : given;
  const linkAttrs = byLinks ? (u, old) => byLinks.attrs(u, old) : null;
  const notes = [];
  const note = (kind, text) => notes.push({ kind, text });
  const seen = {};
  let source = String(html);
  const cites = source.match(CITE_LEFTOVER)?.length ?? 0;
  if (cites) {
    source = source.replace(CITE_LEFTOVER, '');
    note('text', `${cites === 1 ? 'A citation marker' : `${cites} citation markers`} left by a chat assistant (“:contentReference[oaicite:…]”) ${cites === 1 ? 'was' : 'were'} taken out of the text.`);
  }
  for (const m of source.matchAll(LEFT_OUT)) seen[m[1].toLowerCase()] = (seen[m[1].toLowerCase()] ?? 0) + 1;
  // structured data for search engines (an SEO plugin's FAQ or article schema) is not code that runs on the page
  const ld = [...source.matchAll(/<script\b[^<>]*\btype\s*=\s*["']?application\/ld\+json/gi)].length;
  if (ld) {
    note('html', `Structured data for search engines (${ld === 1 ? 'a JSON-LD block' : `${ld} JSON-LD blocks`}) was left out. Add it in the site's templates if the page needs it.`);
    seen.script -= ld;
    if (!seen.script) delete seen.script;
  }
  for (const [tag, n] of Object.entries(seen)) note('html', `${n === 1 ? LEFT_WORDS[tag][0].toUpperCase() + LEFT_WORDS[tag].slice(1) : `${n} × ${LEFT_WORDS[tag]}`} in the old text ${n === 1 ? 'was' : 'were'} left out (nothing that runs comes in).`);
  const root = parseHtml(source);
  const rest = sections?.rest?.format;
  const write = (n) => toMarkdown(n, { base, src: image, link, mdx });
  const pieces = [];
  const used = new Map();
  const inFile = new Map();
  let steps = transform;
  if ((mdx || sections) && rules?.rules?.length) {
    const href = (h) => {
      const own = String(h ?? '').trim();
      if (/^#[^\s<>"'`]+$/.test(own)) return own;
      const safe = safeUrl(h, base);
      return safe ? link(safe) ?? null : null;
    };
    // a prop's Markdown is the part tidied as the rest is (lazy pictures, players, toggles), then written
    const mdWith = (t) => (n) => {
      const box = structuredClone({ tag: 'div', attrs: {}, children: [n] });
      tidy(box, { base, note, transform: t });
      return write(box);
    };
    // a component's children may hold other rules' components (their markers are put in place last to first)
    const htmlWith = (t) => (n) => {
      const box = structuredClone({ tag: 'div', attrs: {}, children: [n] });
      tidy(box, { base, note, transform: t });
      return htmlOut(box, { base, src: image, link, linkAttrs, size });
    };
    const byRule = rulesTransform(rules, { mode: sections ? 'sections' : 'mdx', html: htmlWith(transform), md: mdWith(transform), mdNested: (n) => mdWith(steps)(n), image, link, href, linkAttrs, absOf: (h) => safeUrl(h, base), size, src: (img) => safeUrl(realSrc(img.attrs), base), note, pieces, used, inFile, marker: ruleMarker });
    byRule.mark(root);
    steps = (n, ctx) => {
      const r = byRule(n);
      return r !== undefined ? r : transform?.(n, ctx);
    };
  }
  tidy(root, { base, note, transform: steps });
  // a piece that needs the whole page (a table of contents) is made once the text is known; its headings are the ones
  // that stand in the text between sections (a JSON page), or in the MDX as it will be read (the ids Astro gives them)
  const lazy = pieces.some((p) => p.lazy);
  const finish = (headings) => pieces.forEach((p, i) => p.lazy && (pieces[i] = p.lazy(headings ?? [])));
  if (sections) {
    if (lazy) finish(headingsOfTree(root, textOf));
    return { markdown: '', notes, components: Object.fromEntries(used), sections: sectionsOf(sections.rest ?? null, rest === 'html' ? htmlOut(root, { base, src: image, link, linkAttrs, size }) : write(root), pieces, note) };
  }
  let md = write(root);
  // each marker put in place in one pass over the text (splitting the whole text once per marker grew with the square
  // of a page of many blocks)
  md = md.replace(CARD_MARK, (m, d) => (Number(d) < markdown.length ? String(markdown[Number(d)]).trim() : m));
  if (lazy) {
    // the other pieces first, so the headings inside them are in the text; then the tables of contents
    md = putPieces(md, pieces);
    const headings = headingsOf(md);
    if (!headings) note('rule', 'A table of contents was left empty: the text could not be read to find its headings.');
    finish(headings);
  }
  md = putPieces(md, pieces);
  md = md.replace(/\n{3,}/g, '\n\n').trim();
  const imports = inFile.size ? importsOf(rules, inFile) : [];
  if (imports.length && md) md = `${imports.join('\n')}\n\n${md}`;
  return { markdown: md, notes, components: Object.fromEntries(used) };
}

/** The sections of a page: the rules' pieces where their markers stand, the text between as the `rest` section. */
function sectionsOf(rest, text, pieces, note) {
  const out = [];
  const parts = text.split(RULE_SPLIT);
  for (let i = 0; i < parts.length; i++) {
    if (i % 2) {
      const piece = pieces[Number(parts[i])];
      if (piece) out.push({ discriminant: piece.section, value: piece.value });
      continue;
    }
    const chunk = parts[i].replace(/\n{3,}/g, '\n\n').trim();
    if (!words(chunk)) continue;
    if (rest) out.push({ discriminant: rest.section, value: { [rest.field]: chunk } });
    else note('rule', `Some text between the sections had no section to go in (give the rules sections.rest), so it was left out: “${chunk.length > 120 ? `${chunk.slice(0, 117)}…` : chunk}”.`);
  }
  return out;
}

const words = (s) => String(s).replace(/<[^>]*>/g, ' ').replace(/[^\p{L}\p{N}]+/gu, '');

/** The plain text of a little HTML (a title), through the same reader. */
export const htmlText = (html) => textOf(parseHtml(String(html ?? ''))).trim();
