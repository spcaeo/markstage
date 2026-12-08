// A tidied tree (the importer's, convert/html.mjs) as clean HTML, for a JSON section that keeps HTML (a converter rule's
// `html` source, and the text between sections when `sections.rest.format` is "html"). Only what text needs is written:
// headings, paragraphs, lists, quotes, tables, links and pictures, emphasis and code. Nothing that runs: scripts, styles,
// forms, frames, SVG and every attribute but a link's address (and the target and rel the link rules set), a picture's
// address, alt text, width and height, and a cell's colspan are left out; a link or picture keeps an http(s), mailto, tel or relative address only. Wrappers (div, section, span...)
// are dropped and their insides kept, so a marker paragraph inside one stands between its neighbours. Pure.
import { safeUrl } from '../../library/html.mjs';

const VOID = new Set(['br', 'hr', 'img']);
const KEEP = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li', 'a', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'blockquote', 'img', 'br', 'hr', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'code', 'pre', 'small', 'sup', 'sub']);
const DROP = new Set(['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'object', 'embed', 'canvas', 'form', 'button', 'input', 'select', 'textarea', 'video', 'audio', 'head', 'title', 'link', 'meta']);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * `node` as HTML. `src(url, node)`: the address a picture is written with (null leaves it out); `link(url)`: a link's
 * (null keeps its words alone); `base` makes relative addresses absolute first. `linkAttrs(url, oldAttrs)`: a link's
 * target and rel (the link rules); `size(url, img)`: a picture's {width, height}, written when both are known.
 */
export function htmlOut(node, { base, src = (u) => u, link = (u) => u, linkAttrs = null, size = null } = {}) {
  const walk = (n) => {
    if (n.text !== undefined) return esc(n.text);
    if (DROP.has(n.tag)) return '';
    const inner = (n.children ?? []).map(walk).join('');
    if (!KEEP.has(n.tag)) return inner;
    const attrs = [];
    if (n.tag === 'a') {
      const safe = safeUrl(n.attrs.href, base);
      const href = safe ? link(safe) : /^#[^\s<>"'`]+$/.test(String(n.attrs.href ?? '').trim()) ? String(n.attrs.href).trim() : null;
      if (!href) return inner;
      attrs.push(`href="${esc(href)}"`);
      // the link rules' target and rel (convert/links.mjs), judged on the old address
      const extra = safe && linkAttrs ? linkAttrs(safe, n.attrs) : {};
      if (extra.target) attrs.push(`target="${esc(extra.target)}"`);
      if (extra.rel) attrs.push(`rel="${esc(extra.rel)}"`);
    }
    if (n.tag === 'img') {
      const safe = safeUrl(n.attrs.src, base);
      const to = safe ? src(safe, n) : null;
      if (!to) return '';
      attrs.push(`src="${esc(to)}"`, `alt="${esc(n.attrs.alt ?? '')}"`);
      const wh = size?.(safe, n);
      if (wh?.width && wh?.height) attrs.push(`width="${wh.width}"`, `height="${wh.height}"`);
    }
    if ((n.tag === 'td' || n.tag === 'th') && /^\d{1,3}$/.test(n.attrs.colspan ?? '')) attrs.push(`colspan="${n.attrs.colspan}"`);
    const open = `<${n.tag}${attrs.length ? ` ${attrs.join(' ')}` : ''}>`;
    return VOID.has(n.tag) ? open : `${open}${inner}</${n.tag}>`;
  };
  return walk(node);
}
