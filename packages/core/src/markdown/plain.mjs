// Markdown as plain text: the words a person reads, with the marks gone. Used for the text a machine reads (an FAQ
// answer in structured data). Links keep their words, an image its alt text, code its code; headings, list markers, quote
// marks and emphasis go; blocks are separated by a space. HTML in the Markdown is kept as written, for htmlText to read.
import { unified } from 'unified';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';

const parser = unified().use(remarkParse).use(remarkGfm);

const BLOCK_END = new Set(['paragraph', 'heading', 'listItem', 'blockquote', 'tableRow', 'tableCell', 'code', 'thematicBreak']);
// html inside a line (`a<b>b</b>c`) is part of its words; html between blocks is a block
const BLOCKS_HOLD = new Set(['root', 'blockquote', 'listItem']);

function walk(node, out, parent) {
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'code':
      out.push(node.value);
      break;
    case 'html':
      // raw HTML is left for htmlText: a tag becomes a space, an entity its character
      out.push(node.value);
      if (BLOCKS_HOLD.has(parent?.type)) out.push(' ');
      break;
    case 'image':
      out.push(node.alt ?? '');
      break;
    case 'break':
      out.push(' ');
      break;
    case 'definition':
    case 'footnoteDefinition':
    case 'yaml':
      return;
    default:
      for (const child of node.children ?? []) walk(child, out, node);
  }
  if (BLOCK_END.has(node.type)) out.push(' ');
}

/** The plain text of Markdown `md`: one line, single spaces, trimmed. */
export function markdownText(md) {
  const s = String(md ?? '');
  if (!s.trim()) return '';
  const out = [];
  walk(parser.parse(s), out, null);
  return out.join('').replace(/\s+/g, ' ').trim();
}
