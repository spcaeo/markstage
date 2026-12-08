// Safe SVG (docs/API.md "Media", docs/SECURITY.md "SVG pictures"): an SVG file is XML that a browser may run, so it is
// never stored as it came. cleanSvg() reads it with a strict XML reader, keeps only what an allow-list names, and writes
// it out again from the tree it built, so nothing the reader did not understand survives.
//   Kept: shapes, paths, text, groups, gradients, patterns, clip paths, masks, markers, filters, `use` of a shape in
//   the same file, `title` and `desc`, a `style` element or attribute with plain CSS, and pictures embedded as
//   data: (PNG, JPEG, GIF, WebP).
//   Removed: scripts, event handlers (onclick, onload, …), foreignObject (HTML inside), animation (it can rewrite a
//   link into javascript:), `a` links (their content stays), iframes and any element or attribute not on the list,
//   anything from another namespace (editor metadata), and every outside reference: an address that is not `#id`,
//   a `url()` that is not `#id`, @import, @font-face, javascript: and data: other than a picture.
//   Refused, with the reason: not UTF-8 or not well-formed XML, a DOCTYPE with its own entities (the billion-laughs
//   and external-entity tricks), an entity the reader does not know, a root that is not <svg>, or a file too complex
//   (nesting over 64, 50 000 elements).
// The answer says what was removed, so a person is told "a script was removed", not left to wonder.
import crypto from 'node:crypto';
import { HttpError } from '../util.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const MAX_DEPTH = 64;
const MAX_ELEMENTS = 50_000;
const MAX_ATTRS = 64;
const MAX_BYTES = 5 * 1024 * 1024;
// no style or attribute value longer than this (path data, points and an embedded picture excepted): every check on a
// value reads it, and none of them is allowed to be slow on a hostile one
const MAX_VALUE = 64 * 1024;
const LONG_OK = new Set(['d', 'points', 'values', 'tableValues', 'kernelMatrix']);
// the most <use> elements a drawing may expand to, counting those inside the shapes it uses (a <use> bomb)
const MAX_USES = 5000;
// and how deep shapes may use shapes that use shapes (each level is a few calls: never near the end of the stack)
const MAX_USE_DEPTH = 300;

const ELEMENTS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textPath', 'image',
  'linearGradient', 'radialGradient', 'stop', 'pattern', 'clipPath', 'mask', 'marker', 'style', 'switch',
  'filter', 'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite', 'feConvolveMatrix', 'feDiffuseLighting', 'feDisplacementMap', 'feDistantLight', 'feDropShadow', 'feFlood',
  'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur', 'feMerge', 'feMergeNode', 'feMorphology', 'feOffset', 'fePointLight', 'feSpecularLighting', 'feSpotLight', 'feTile', 'feTurbulence',
]);
// an element that is dropped but whose content is kept (a link: the picture it wrapped stays, the link goes)
const UNWRAP = new Set(['a']);

const ATTRS = new Set([
  'id', 'class', 'style', 'lang', 'xml:space', 'xml:lang', 'role', 'tabindex', 'focusable', 'version', 'type', 'media',
  'viewBox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'fr', 'd', 'points', 'dx', 'dy', 'rotate', 'transform', 'preserveAspectRatio', 'overflow', 'pathLength',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'color',
  'clip-path', 'clip-rule', 'mask', 'filter', 'marker-start', 'marker-mid', 'marker-end', 'visibility', 'display', 'shape-rendering', 'image-rendering', 'color-interpolation', 'color-interpolation-filters', 'paint-order', 'vector-effect',
  'font-family', 'font-size', 'font-style', 'font-weight', 'font-variant', 'font-stretch', 'text-anchor', 'text-decoration', 'text-rendering', 'dominant-baseline', 'alignment-baseline', 'baseline-shift', 'letter-spacing', 'word-spacing', 'writing-mode', 'direction', 'unicode-bidi', 'textLength', 'lengthAdjust', 'startOffset', 'method', 'spacing',
  'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'patternUnits', 'patternContentUnits', 'patternTransform', 'clipPathUnits', 'maskUnits', 'maskContentUnits', 'filterUnits', 'primitiveUnits',
  'markerWidth', 'markerHeight', 'markerUnits', 'refX', 'refY', 'orient', 'requiredFeatures', 'systemLanguage',
  'in', 'in2', 'result', 'mode', 'values', 'operator', 'k1', 'k2', 'k3', 'k4', 'stdDeviation', 'radius', 'baseFrequency', 'numOctaves', 'seed', 'stitchTiles', 'scale', 'xChannelSelector', 'yChannelSelector', 'flood-color', 'flood-opacity',
  'lighting-color', 'surfaceScale', 'diffuseConstant', 'specularConstant', 'specularExponent', 'kernelMatrix', 'order', 'divisor', 'bias', 'targetX', 'targetY', 'edgeMode', 'preserveAlpha', 'azimuth', 'elevation', 'z', 'pointsAtX', 'pointsAtY', 'pointsAtZ', 'limitingConeAngle',
  'tableValues', 'slope', 'intercept', 'amplitude', 'exponent',
]);
// aria-* and data-* are plain text for assistive tools and editors
const ATTR_PATTERN = /^(aria-[a-z-]+|data-[A-Za-z0-9_.-]+)$/;
// a reference to something in the same file: the only kind of address allowed
const LOCAL_REF = /^\s*#[^\s#]+\s*$/;
const DATA_IMAGE = /^\s*data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const BAD_VALUE = /javascript:|vbscript:|livescript:|expression\s*\(|-moz-binding|behavior\s*:|@import/i;

const refuse = (reason) => new HttpError(415, 'unsupported-type', `This SVG cannot be used: ${reason}`);

// ---- reading -------------------------------------------------------------------------------------------------------

const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;
// (sticky: read at a position, never copying the rest of the file)
const TAG_NAME = /[^\s/>]*/y;
const ATTR = /([^\s=/>"']+)\s*=\s*("([^"]*)"|'([^']*)')/y;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(text, where) {
  // one pass: a & is the start of an entity or it is not allowed (XML forbids a bare one, and a browser refuses the file)
  return text.replace(/&(#x[0-9A-Fa-f]{1,6}|#[0-9]{1,7}|[A-Za-z][A-Za-z0-9]*);|&/g, (m, e) => {
    if (e === undefined) throw refuse(`a stray & in ${where}`);
    if (e[0] !== '#') {
      if (!(e in ENTITIES)) throw refuse(`it uses an entity (&${e};) it does not define`);
      return ENTITIES[e];
    }
    const cp = e[1] === 'x' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
    // XML's allowed characters: no controls other than tab, line feed, carriage return
    if (!(cp === 9 || cp === 10 || cp === 13 || (cp >= 0x20 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff))) throw refuse('it has a character XML does not allow');
    return String.fromCodePoint(cp);
  });
}

/** The file as a tree: {name, attrs: [[name, value]], children: [node | string]}; throws a refusal for anything not plain XML. */
export function parse(text) {
  let i = 0;
  const n = text.length;
  const fail = (why) => refuse(`${why} (at character ${i})`);
  // XML declaration, only at the very start
  if (text.startsWith('<?xml')) {
    const end = text.indexOf('?>');
    if (end < 0) throw fail('the XML declaration is not closed');
    i = end + 2;
  }
  let root = null;
  const stack = [];
  let count = 0;
  const skipSpace = () => {
    while (i < n && /\s/.test(text[i])) i++;
  };
  const addText = (t) => {
    if (!t) return;
    if (!stack.length) {
      if (t.trim()) throw fail('text outside the <svg> element');
      return;
    }
    stack.at(-1).children.push(t);
  };
  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) {
      addText(decodeEntities(text.slice(i), 'the text'));
      i = n;
      break;
    }
    if (lt > i) addText(decodeEntities(text.slice(i, lt), 'the text'));
    i = lt;
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      if (end < 0) throw fail('a comment is not closed');
      i = end + 3;
    } else if (text.startsWith('<![CDATA[', i)) {
      const end = text.indexOf(']]>', i + 9);
      if (end < 0) throw fail('a CDATA section is not closed');
      if (!stack.length) throw fail('text outside the <svg> element');
      stack.at(-1).children.push(text.slice(i + 9, end));
      i = end + 3;
    } else if (text.startsWith('<!', i)) {
      // a DOCTYPE is fine as a plain line (editors write one); with its own [ … ] it can define entities: refused
      if (!/^<!DOCTYPE\s/i.test(text.slice(i, i + 10)) || stack.length || root) throw fail('a declaration the reader does not take');
      let j = i + 9;
      let q = null;
      for (; j < n; j++) {
        const c = text[j];
        if (q) {
          if (c === q) q = null;
        } else if (c === '"' || c === "'") q = c;
        else if (c === '[') throw refuse('it has a DOCTYPE with its own entities (a way to read other files or to make a file that grows without end)');
        else if (c === '>') break;
      }
      if (j >= n) throw fail('the DOCTYPE is not closed');
      i = j + 1;
    } else if (text.startsWith('<?', i)) {
      // a processing instruction (an XML stylesheet, …) is dropped
      const end = text.indexOf('?>', i + 2);
      if (end < 0) throw fail('a processing instruction is not closed');
      i = end + 2;
    } else if (text.startsWith('</', i)) {
      const end = text.indexOf('>', i);
      if (end < 0) throw fail('an end tag is not closed');
      const name = text.slice(i + 2, end).trim();
      const open = stack.pop();
      if (!open || open.name !== name) throw fail(`</${name.slice(0, 40)}> does not match what was opened`);
      i = end + 1;
      if (!stack.length) {
        skipSpace();
      }
    } else {
      // a start tag
      i++;
      TAG_NAME.lastIndex = i;
      const name = TAG_NAME.exec(text)[0];
      if (!NAME.test(name)) throw fail(`<${name.slice(0, 40)}> is not a tag name`);
      i += name.length;
      const attrs = [];
      let selfClose = false;
      for (;;) {
        skipSpace();
        if (i >= n) throw fail('a tag is not closed');
        if (text[i] === '>') {
          i++;
          break;
        }
        if (text.startsWith('/>', i)) {
          selfClose = true;
          i += 2;
          break;
        }
        ATTR.lastIndex = i;
        const m = ATTR.exec(text);
        if (!m || !NAME.test(m[1])) throw fail('an attribute is not name="value"');
        if (attrs.some(([k]) => k === m[1])) throw fail(`the attribute ${m[1]} is given twice`);
        if (attrs.length >= MAX_ATTRS) throw refuse(`an element has more than ${MAX_ATTRS} attributes`);
        const raw = m[3] ?? m[4];
        if (raw.includes('<')) throw fail('an attribute value holds a <');
        attrs.push([m[1], decodeEntities(raw, `the attribute ${m[1]}`)]);
        i += m[0].length;
      }
      const el = { name, attrs, children: [] };
      if (++count > MAX_ELEMENTS) throw refuse(`it has more than ${MAX_ELEMENTS} elements`);
      if (stack.length) stack.at(-1).children.push(el);
      else if (root) throw fail('more than one root element');
      else root = el;
      if (!selfClose) {
        stack.push(el);
        if (stack.length > MAX_DEPTH) throw refuse(`it is nested more than ${MAX_DEPTH} deep`);
      }
    }
  }
  if (stack.length) throw fail(`<${stack.at(-1).name}> is not closed`);
  if (!root) throw refuse('it holds no <svg> element');
  return root;
}

// ---- cleaning ------------------------------------------------------------------------------------------------------

/**
 * The text of every url( in `text`, read in one pass: [argument, …], or null when one is not closed. Never a regular
 * expression that can start over at every url( (a hostile file of `url(` made those take seconds): each url( is read from
 * where the last one ended, so the work is the length of the text.
 */
function urlArgs(text) {
  const re = /url\(/gi;
  const out = [];
  let at = 0;
  for (;;) {
    re.lastIndex = at;
    const m = re.exec(text);
    if (!m) return out;
    let p = m.index + 4;
    while (p < text.length && /\s/.test(text[p])) p++;
    const q = text[p];
    if (q === '"' || q === "'") {
      const e = text.indexOf(q, p + 1);
      if (e < 0) return null;
      out.push(text.slice(p + 1, e));
      p = e + 1;
      while (p < text.length && /\s/.test(text[p])) p++;
      if (text[p] !== ')') return null;
      at = p + 1;
    } else {
      const e = text.indexOf(')', p);
      if (e < 0) return null;
      out.push(text.slice(p, e));
      at = e + 1;
    }
  }
}
const localRefs = (text) => {
  const args = urlArgs(text);
  return args !== null && args.every((a) => LOCAL_REF.test(a));
};

/** CSS comments taken out in one pass (an unclosed one runs to the end, as in a browser). */
function stripComments(text) {
  let out = '';
  let at = 0;
  for (;;) {
    const i = text.indexOf('/*', at);
    if (i < 0) return out + text.slice(at);
    out += text.slice(at, i);
    const e = text.indexOf('*/', i + 2);
    if (e < 0) return out;
    at = e + 2;
  }
}

/** CSS that only styles: no outside address, no at-rule but animation and media, no escapes. Returns the text or null. */
function safeCss(css, { rules = true } = {}) {
  if (css.length > MAX_VALUE) throw refuse('a style is longer than 64 KB');
  const text = stripComments(css).trim();
  if (/[\\<]/.test(text) || BAD_VALUE.test(text) || /image-set\s*\(|\bsrc\s*\(|\belement\s*\(/i.test(text)) return null;
  for (const at of text.matchAll(/@([A-Za-z-]+)/g)) if (!rules || !/^(-webkit-)?(keyframes|media)$/i.test(at[1])) return null;
  // an unclosed url( would hide an address, so it is a refusal too
  if (!localRefs(text)) return null;
  return text;
}

/** A plain attribute value: no script, no data other than a picture, and every url() a reference to this file. */
function safeValue(v) {
  if (v.length > 1_000_000 || BAD_VALUE.test(v)) return false;
  if (/data:/i.test(v) && !DATA_IMAGE.test(v)) return false;
  return localRefs(v);
}

/**
 * The page-wide danger of a <style> in an SVG that is put inline in a page: its rules would restyle the page. So a rule is
 * kept only when its selectors are plain: a tag (or `*`), `.class`, `#id` and `[attribute]` (quotes read properly) joined
 * by descendant spaces, and each is put behind the picture's own id (`.a{…}` becomes `#id .a{…}`). A rule with a
 * combinator (`>`, `+`, `~`), a pseudo-class or function, a brace or comma it cannot place, or quotes it cannot read is
 * dropped, and so is one that styles only the picture's own box. @media is kept the same way, and @keyframes with the scope in front of their names (a keyframe name is
 * page-wide), the picture's animations renamed to match.
 * Strings are skipped by every scan (a `{` or `,` inside quotes is text), and a string that does not close on its line
 * (where a browser ends it) refuses the whole style. Returns the CSS, or null for CSS that is not rules.
 * `state.dropped` counts the rules dropped.
 */
const COMPOUND = /^(?:[A-Za-z][A-Za-z0-9_-]*|\*)?(?:(?:\.|#)[A-Za-z_][A-Za-z0-9_-]*|\[[A-Za-z_:][A-Za-z0-9_:.-]*(?:[~|^$*]?=(?:"[^"\\]*"|'[^'\\]*'|[A-Za-z0-9_-]+))?\])*$/;

/** The index just after the string that starts at css[i], or -1 when it does not close on its line. */
function skipString(css, i) {
  const q = css[i];
  for (let p = i + 1; p < css.length; p++) {
    const c = css[p];
    if (c === q) return p + 1;
    if (c === '\n' || c === '\r' || c === '\f') return -1;
  }
  return -1;
}

/** `text` cut at `sep` where it is outside strings and [ ]; null when a string cannot be read. */
function splitTop(text, sep) {
  const parts = [];
  let from = 0;
  let depth = 0;
  for (let p = 0; p < text.length; p++) {
    const c = text[p];
    if (c === '"' || c === "'") {
      p = skipString(text, p) - 1;
      if (p < 0) return null;
    } else if (c === '[') depth++;
    else if (c === ']') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (sep === ' ' ? /\s/.test(c) : c === sep)) {
      parts.push(text.slice(from, p));
      from = p + 1;
    }
  }
  parts.push(text.slice(from));
  return parts;
}

/** A selector of plain compounds with its spaces made single, or null. */
function plainSelector(sel) {
  const parts = splitTop(sel.trim(), ' ');
  if (!parts) return null;
  const compounds = parts.filter((x) => x !== '');
  if (!compounds.length || !compounds.every((c) => c !== '' && COMPOUND.test(c))) return null;
  return compounds.join(' ');
}

function scopeCss(css, scope, state, depth = 0) {
  if (depth > 3) return null;
  const n = css.length;
  let out = '';
  let at = 0;
  while (at < n) {
    while (at < n && /\s/.test(css[at])) at++;
    if (at >= n) break;
    // the rule's first { outside strings and [ ]
    let p = at;
    let brackets = 0;
    while (p < n) {
      const c = css[p];
      if (c === '"' || c === "'") {
        p = skipString(css, p);
        if (p < 0) return null;
        continue;
      }
      if (c === '[') brackets++;
      else if (c === ']') brackets = Math.max(0, brackets - 1);
      else if (brackets === 0 && c === '{') break;
      else if (brackets === 0 && (c === ';' || c === '}')) return null;
      p++;
    }
    if (p >= n) return null;
    const open = p;
    // its matching }, braces in strings left alone
    let level = 1;
    p = open + 1;
    while (p < n && level) {
      const c = css[p];
      if (c === '"' || c === "'") {
        p = skipString(css, p);
        if (p < 0) return null;
        continue;
      }
      if (c === '{') level++;
      else if (c === '}') level--;
      p++;
    }
    if (level) return null;
    const prelude = css.slice(at, open).trim();
    const body = css.slice(open + 1, p - 1);
    at = p;
    if (prelude.startsWith('@')) {
      if (/^@media\b[\sA-Za-z0-9():,.%/_-]*$/i.test(prelude)) {
        const inner = scopeCss(body, scope, state, depth + 1);
        if (inner === null) return null;
        out += `${prelude}{${inner}}`;
      } else if (/^@(-webkit-)?keyframes\s+[A-Za-z_][A-Za-z0-9_-]*$/i.test(prelude)) {
        // keyframe names are page-wide: the picture's own get its scope in front, so they never replace the page's
        const [, webkit = '', name] = /^@(-webkit-)?keyframes\s+(\S+)$/i.exec(prelude);
        // (the scope is always a server-made ms-… id, which no page uses for its own keyframes: a name already behind it was renamed by an earlier cleaning)
        const renamed = name.startsWith(`${scope}-`) ? name : `${scope}-${name}`;
        state.keyframes?.set(name, renamed);
        out += `@${webkit}keyframes ${renamed}{${body}}`;
      }
      else state.dropped++;
      continue;
    }
    const list = splitTop(prelude, ',');
    // a selector the file wrote behind its own root id is put behind the server's scope instead
    const own = state.ownId ? `#${state.ownId}` : null;
    const sels = list?.map(plainSelector).map((x) => (x && own && x.startsWith(`${own} `) ? `#${scope}${x.slice(own.length)}` : x));
    // (an id of its own is the picture's box: nothing may be said about that from inside)
    if (!sels || sels.some((x) => x === null || x === `#${scope}` || (own && x === own))) {
      state.dropped++;
      continue;
    }
    out += `${sels.map((x) => (x.startsWith(`#${scope} `) ? x : `#${scope} ${x}`)).join(',')}{${body.trim()}}`;
  }
  return out;
}

/**
 * The style of an <svg> element (the picture's own box) with only what paints it: fill, stroke, colour, opacity, fonts.
 * No width or height either: an inline style beats the site's CSS, so `width:100vw;height:100vh` in a fixed header would
 * cover the screen. The width and height attributes stay, and the site's CSS beats those.
 * An allow-list, not a list of what to drop: position, z-index and inset could put it over the page it is in, and so
 * could transform, translate, scale, rotate, a negative margin, an animation or anything CSS adds later.
 */
const SVG_BOX_STYLE = /^(display|vertical-align|fill(-opacity|-rule)?|stroke(-[a-z]+)*|color|opacity|font(-[a-z]+)*|paint-order|shape-rendering|text-rendering|color-interpolation(-filters)?)$/;
function withoutBoxRules(css) {
  const parts = splitTop(css, ';');
  if (!parts) return { css: null, dropped: 0 };
  const kept = parts.filter((d) => {
    const colon = d.indexOf(':');
    return colon > 0 && SVG_BOX_STYLE.test(d.slice(0, colon).trim().toLowerCase());
  });
  return { css: kept.join(';').trim(), dropped: parts.filter((d) => d.trim()).length - kept.length };
}

// what the outer <svg> may carry: its size and place in the text, names for screen readers, and paint that stays inside
const ROOT_ATTRS = /^(xmlns(:[A-Za-z][\w.-]*)?|id|class|style|viewBox|width|height|x|y|preserveAspectRatio|role|aria-[a-z]+|version|baseProfile|lang|xml:lang|xml:space|focusable|data-[a-z0-9-]+|display|vertical-align|fill(-opacity|-rule)?|stroke(-[a-z]+)*|color|opacity|font(-[a-z]+)*|paint-order|shape-rendering|text-rendering|color-interpolation(-filters)?)$/;

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;').replace(/[\t\n\r]/g, (c) => `&#${c.charCodeAt(0)};`);
// (the two forms of a number are alternatives, not an optional part: `[0-9]*\.?[0-9]+` can split a long run of digits
// in as many ways as it is long, which a hostile width made quadratic)
// (and the spaces are trimmed first: two `\s*` around an optional "px" could split a long run of spaces between them)
const lengthOf = (v) => {
  const m = /^([0-9]*\.[0-9]+|[0-9]+)\s*(?:px)?$/i.exec(String(v ?? '').trim());
  return m ? Number(m[1]) : null;
};

/**
 * A safe copy of an SVG file: {buffer, width, height, removed: ['a script', …]} (removed: what was left out, in plain
 * words, each kind once). Throws a 415 HttpError, in plain words, for a file it cannot make safe.
 */
export function cleanSvg(input) {
  if (input.length > MAX_BYTES) throw refuse('it is larger than 5 MB');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    throw refuse('it is not UTF-8 text');
  }
  text = text.replace(/^﻿/, '');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw refuse('it has control characters');
  const tree = parse(text);

  const removed = new Set();
  const note = (w) => removed.add(w);

  // namespaces in scope: prefix ('' for the default) -> uri, from the xmlns attributes of the element and its parents
  const resolve = (name, scope) => {
    const i = name.indexOf(':');
    return i < 0 ? { prefix: '', local: name, uri: scope.get('') ?? null } : { prefix: name.slice(0, i), local: name.slice(i + 1), uri: scope.get(name.slice(0, i)) ?? null };
  };

  const kept = (el, scopeIn, depth) => {
    const scope = new Map(scopeIn);
    for (const [k, v] of el.attrs) {
      if (k === 'xmlns') scope.set('', v);
      else if (k.startsWith('xmlns:')) scope.set(k.slice(6), v);
    }
    const q = resolve(el.name, scope);
    const inSvg = q.uri === SVG_NS;
    const content = () => el.children.flatMap((c) => (typeof c === 'string' ? [c] : kept(c, scope, depth + 1)));
    if (!inSvg) {
      note(q.uri ? 'content from another system (editor metadata or foreign markup)' : 'an element with no namespace');
      return [];
    }
    if (UNWRAP.has(q.local)) {
      note('a link (its content stays)');
      return content();
    }
    if (!ELEMENTS.has(q.local)) {
      note(/^script$/i.test(q.local) ? 'a script' : /^foreignObject$/i.test(q.local) ? 'foreignObject (HTML inside the picture)' : /^(animate|animateTransform|animateMotion|set|animateColor|mpath|discard)$/i.test(q.local) ? 'an animation' : /^(iframe|object|embed|audio|video|canvas)$/i.test(q.local) ? `an embedded ${q.local}` : `an element (${q.local.slice(0, 30)}) that is not part of a picture`);
      return [];
    }
    // attributes
    const attrs = [];
    for (const [k, v] of el.attrs) {
      if (k === 'xmlns' || k.startsWith('xmlns:')) continue;
      const a = resolve(k, scope);
      let name = k;
      if (a.prefix) {
        if ((a.uri === XLINK_NS || (a.prefix === 'xlink' && a.uri === null)) && a.local === 'href') name = 'href';
        else if (a.prefix === 'xml' && (a.local === 'space' || a.local === 'lang')) name = k;
        else {
          note('attributes from another system');
          continue;
        }
      }
      if (name === 'href' && attrs.some(([k]) => k === 'href')) continue;
      if (name === 'href') {
        const okImage = q.local === 'image' && DATA_IMAGE.test(v);
        if (!okImage && !(q.local !== 'image' && LOCAL_REF.test(v))) {
          note('an outside address (href)');
          continue;
        }
        attrs.push([name, v.trim()]);
        continue;
      }
      if (/^on/i.test(name)) {
        note('event handlers (onclick, onload, …)');
        continue;
      }
      if (!ATTRS.has(name) && !ATTR_PATTERN.test(name)) {
        note('an attribute that is not part of a picture');
        continue;
      }
      if (v.length > MAX_VALUE && name !== 'style' && !LONG_OK.has(name)) throw refuse(`the attribute ${name.slice(0, 30)} is longer than 64 KB`);
      if (name === 'style') {
        let css = safeCss(v, { rules: false });
        // an <svg> may not position itself over the page it is in
        if (css && q.local === 'svg') {
          const r = withoutBoxRules(css);
          if (r.dropped || r.css === null) note('position rules on the picture itself');
          css = r.css;
        }
        if (css === null) note('a style with an outside address or script');
        else if (css) attrs.push([name, css]);
        continue;
      }
      // an <svg> may not move or scale itself over the page it is in (its own box), by attribute either
      if (q.local === 'svg' && name === 'transform') {
        note('position rules on the picture itself');
        continue;
      }
      // the outer <svg> keeps only an allow-list of attributes: overflow="visible" with a huge shape, or a filter whose
      // region is larger than the picture, paints past its box over the page (shapes inside are clipped by it)
      if (q.local === 'svg' && depth === 0 && !ROOT_ATTRS.test(name)) {
        note('effects on the picture itself that reach past its box');
        continue;
      }
      if (name === 'type' && !(q.local === 'style' && v.trim().toLowerCase() === 'text/css') && q.local !== 'feColorMatrix' && q.local !== 'feTurbulence') continue;
      if (!safeValue(v)) {
        note('an outside address or script in a value');
        continue;
      }
      attrs.push([name, v]);
    }
    if (q.local === 'style') {
      const css = safeCss(el.children.filter((c) => typeof c === 'string').join(''));
      if (css === null) {
        note('a style with an outside address, an @import or a script');
        return [];
      }
      return [{ name: 'style', attrs, children: css ? [css] : [] }];
    }
    // text only where text belongs; white space between shapes is kept as it is
    const children = content();
    if (q.local === 'image' && !attrs.some(([k]) => k === 'href')) return [];
    return [{ name: q.local, attrs, children }];
  };

  // a file with no xmlns on <svg> still is one (a browser draws it when it is inline): the standard one is added
  if (tree.name === 'svg' && !tree.attrs.some(([k]) => k === 'xmlns')) tree.attrs.push(['xmlns', SVG_NS]);
  const rootEl = kept(tree, new Map(), 0)[0];
  if (!rootEl || rootEl.name !== 'svg') throw refuse('its main element is not <svg>');

  // a <use> bomb: symbols that use symbols that use symbols, each many times, draw more than any browser can; a drawing that
  // uses itself is no drawing. The uses are counted as they expand, and the count is capped
  const ids = new Map();
  const collect = (n) => {
    if (typeof n === 'string') return;
    const id = n.attrs.find(([k]) => k === 'id')?.[1];
    if (id && !ids.has(id)) ids.set(id, n);
    for (const c of n.children) collect(c);
  };
  collect(rootEl);
  // what is only drawn when something names it (a symbol, a definition, a pattern, a mask…) counts where it is named, not where it sits
  const NOT_DRAWN = new Set(['defs', 'symbol', 'clipPath', 'mask', 'pattern', 'marker', 'linearGradient', 'radialGradient', 'filter']);
  const memo = new Map();
  const active = new Set();
  /** The <use> copies a shape draws, counting those inside the shapes it uses or paints with (url(#id)). */
  const inner = (n, depth = 0) => {
    if (typeof n === 'string') return 0;
    if (depth > MAX_USE_DEPTH) throw refuse(`its shapes use each other more than ${MAX_USE_DEPTH} deep`);
    if (memo.has(n)) return memo.get(n);
    if (active.has(n)) throw refuse('a <use> or a paint reaches the shape it is inside (a drawing that uses itself)');
    active.add(n);
    let c = 0;
    for (const ch of n.children) c += typeof ch === 'string' || NOT_DRAWN.has(ch.name) ? 0 : inner(ch, depth + 1);
    for (const [k, v] of n.attrs) {
      if (k === 'href') {
        if (n.name === 'use') {
          const t = ids.get(v.trim().slice(1));
          c += 1 + (t ? inner(t, depth + 1) : 0);
        }
      } else if (v.includes('url(')) {
        for (const arg of urlArgs(v) ?? []) {
          const t = ids.get(arg.trim().slice(1));
          if (t) c += inner(t, depth + 1);
        }
      }
      if (c > MAX_USES) throw refuse(`it draws more than ${MAX_USES} copies of its own shapes (<use> inside <use>)`);
    }
    active.delete(n);
    memo.set(n, c);
    return c;
  };
  if (inner(rootEl) > MAX_USES) throw refuse(`it draws more than ${MAX_USES} copies of its own shapes (<use> inside <use>)`);

  // <style>: kept only behind the picture's own id, so put inline in a page it cannot restyle the page
  const styles = [];
  const findStyles = (n) => {
    if (typeof n === 'string') return;
    if (n.name === 'style') styles.push(n);
    for (const c of n.children) findStyles(c);
  };
  findStyles(rootEl);
  if (styles.length) {
    // the scope is always an id the server makes: the file's own could be "main" or "content", and its rules would then
    // reach that part of the page. The file's own root id gives way (rules written behind it are re-based)
    const ownId = rootEl.attrs.find(([k]) => k === 'id')?.[1];
    // (an id the server already made is kept, so cleaning a clean file changes nothing; it can only name another picture)
    const scope = /^ms-[0-9a-f]{8}$/.test(ownId ?? '') ? ownId : `ms-${crypto.createHash('sha1').update(input).digest('hex').slice(0, 8)}`;
    rootEl.attrs = [...rootEl.attrs.filter(([k]) => k !== 'id'), ['id', scope]];
    const state = { dropped: 0, keyframes: new Map(), ownId: ownId && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(ownId) ? ownId : null };
    for (const st of styles) {
      const scoped = scopeCss(st.children.join(''), scope, state);
      if (scoped === null) {
        st.children = [];
        state.dropped++;
      } else st.children = scoped ? [scoped] : [];
    }
    // the picture's animations name its renamed keyframes: in its <style> rules and in its elements' style attributes
    if (state.keyframes.size) {
      const rename = (css) => css.replace(/(animation(?:-name)?\s*:)([^;{}]*)/gi, (_, head, value) => head + value.split(/([\s,]+)/).map((t) => state.keyframes.get(t) ?? t).join(''));
      const walk = (n) => {
        if (typeof n === 'string') return;
        if (n.name === 'style') n.children = n.children.map(rename);
        n.attrs = n.attrs.map(([k, v]) => (k === 'style' ? [k, rename(v)] : [k, v]));
        for (const c of n.children) walk(c);
      };
      walk(rootEl);
    }
    if (state.dropped) note('style rules that reach outside the picture');
  }

  const write = (node) => {
    if (typeof node === 'string') return esc(node);
    const attrs = [...node.attrs.map(([k, v]) => ` ${k}="${escAttr(v)}"`)].join('');
    if (!node.children.length) return `<${node.name}${attrs}/>`;
    return `<${node.name}${attrs}>${node.children.map(write).join('')}</${node.name}>`;
  };
  rootEl.attrs = [['xmlns', SVG_NS], ...rootEl.attrs.filter(([k]) => k !== 'xmlns')];
  const svg = write(rootEl);

  // size, for the library: viewBox first, then width and height
  const vb = (rootEl.attrs.find(([k]) => k === 'viewBox')?.[1] ?? '').trim().split(/[\s,]+/).map(Number);
  const w = lengthOf(rootEl.attrs.find(([k]) => k === 'width')?.[1]);
  const h = lengthOf(rootEl.attrs.find(([k]) => k === 'height')?.[1]);
  const box = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0 ? { width: Math.round(vb[2]), height: Math.round(vb[3]) } : null;
  const size = w && h ? { width: Math.round(w), height: Math.round(h) } : box ?? { width: null, height: null };
  return { buffer: Buffer.from(svg, 'utf8'), width: size.width, height: size.height, removed: [...removed].sort() };
}
