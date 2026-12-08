// Markdown as HTML, for a section whose long text is kept as Markdown (the prose section, docs/SECTIONS.md): the same
// reader as the editor's (remark with GitHub's tables, strikethrough and task lists), written out by a small writer
// that escapes every text and attribute and keeps only http(s), mailto, tel, site and #anchor addresses. Raw HTML in
// the Markdown is the site's own text (the same trust as an HTML body) and is kept as written. Pure; linear in the text.
import { parser } from './parse.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * An address a link or picture may have: http(s), mailto, tel, a site path, a relative one or #anchor; else null. A
 * browser drops tabs and line breaks anywhere in an address and control characters and spaces at its ends
 * ("java&#9;script:" is "javascript:"), so they are dropped first, and the scheme is read from what the browser reads.
 */
function safeHref(url) {
  const s = String(url ?? '').replace(/[\t\n\r]/g, '');
  // the ends are trimmed with index loops: a pattern anchored at the end (`[ ]+$`) starts over at every space of a long
  // run in the middle ("a" + 40,000 spaces + "b" took 0.7 s)
  let from = 0;
  let to = s.length;
  while (from < to && s.charCodeAt(from) <= 0x20) from++;
  while (to > from && s.charCodeAt(to - 1) <= 0x20) to--;
  const u = s.slice(from, to);
  if (!u) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(u);
  if (scheme && !['http', 'https', 'mailto', 'tel'].includes(scheme[1].toLowerCase())) return null;
  return u;
}

/** The HTML of one mdast node and its children. `defs`: the link references' definitions. */
function render(node, defs) {
  const kids = () => (node.children ?? []).map((c) => render(c, defs)).join('');
  switch (node.type) {
    case 'root':
      return (node.children ?? []).map((c) => render(c, defs)).join('\n');
    case 'paragraph':
      return `<p>${kids()}</p>`;
    case 'heading':
      return `<h${node.depth}>${kids()}</h${node.depth}>`;
    case 'text':
      return esc(node.value);
    case 'emphasis':
      return `<em>${kids()}</em>`;
    case 'strong':
      return `<strong>${kids()}</strong>`;
    case 'delete':
      return `<del>${kids()}</del>`;
    case 'inlineCode':
      return `<code>${esc(node.value)}</code>`;
    case 'code':
      return `<pre><code${node.lang ? ` class="language-${esc(node.lang.split(/\s/)[0])}"` : ''}>${esc(node.value)}</code></pre>`;
    case 'break':
      return '<br>';
    case 'thematicBreak':
      return '<hr>';
    case 'blockquote':
      return `<blockquote>${(node.children ?? []).map((c) => render(c, defs)).join('\n')}</blockquote>`;
    case 'list': {
      const tag = node.ordered ? 'ol' : 'ul';
      const start = node.ordered && node.start !== null && node.start !== undefined && node.start !== 1 ? ` start="${Number(node.start)}"` : '';
      return `<${tag}${start}>${(node.children ?? []).map((c) => render({ ...c, tight: !node.spread }, defs)).join('')}</${tag}>`;
    }
    case 'listItem': {
      const check = typeof node.checked === 'boolean' ? `<input type="checkbox" disabled${node.checked ? ' checked' : ''}> ` : '';
      // a tight list's paragraphs are written without <p>, as Markdown readers do
      const inner = (node.children ?? []).map((c) => (node.tight && c.type === 'paragraph' ? (c.children ?? []).map((x) => render(x, defs)).join('') : render(c, defs))).join('');
      return `<li>${check}${inner}</li>`;
    }
    case 'link':
    case 'linkReference': {
      const href = safeHref(node.type === 'link' ? node.url : defs.get(String(node.identifier).toLowerCase())?.url);
      if (!href) return kids();
      const title = node.title ? ` title="${esc(node.title)}"` : '';
      return `<a href="${esc(href)}"${title}>${kids()}</a>`;
    }
    case 'image':
    case 'imageReference': {
      const src = safeHref(node.type === 'image' ? node.url : defs.get(String(node.identifier).toLowerCase())?.url);
      return src ? `<img src="${esc(src)}" alt="${esc(node.alt ?? '')}">` : '';
    }
    case 'table': {
      const align = node.align ?? [];
      const row = (r, cell) => `<tr>${(r.children ?? []).map((c, i) => `<${cell}${align[i] ? ` style="text-align:${align[i]}"` : ''}>${(c.children ?? []).map((x) => render(x, defs)).join('')}</${cell}>`).join('')}</tr>`;
      const [head, ...body] = node.children ?? [];
      return `<table>${head ? `<thead>${row(head, 'th')}</thead>` : ''}${body.length ? `<tbody>${body.map((r) => row(r, 'td')).join('')}</tbody>` : ''}</table>`;
    }
    case 'html':
      return node.value;
    case 'definition':
      return '';
    default:
      return kids();
  }
}

/** Markdown text as HTML. */
export function markdownToHtml(markdown) {
  const tree = parser.parse(String(markdown ?? ''));
  const defs = new Map();
  const walk = (n) => {
    if (n.type === 'definition') defs.set(String(n.identifier).toLowerCase(), n);
    for (const c of n.children ?? []) walk(c);
  };
  walk(tree);
  return render(tree, defs);
}
