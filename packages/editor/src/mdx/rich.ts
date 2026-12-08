// Rich text in a component's setting (docs/MDX.md "Rich text in a setting"): the value is a Markdown string; the panel edits
// it with a small copy of the editor and writes it back as Markdown. No DOM here, so tests run it in Node.
//
//   richDoc(markdown)          the document for a value, or null when it uses something the small editor cannot show
//                              (a table, a picture, raw HTML): the panel then offers the Markdown itself
//   richMarkdown(doc, was)     the value for an edited document; blocks that did not change are kept as they were
import { createConverter } from '@markstage/core';

type Doc = { type: string; attrs?: Record<string, unknown>; content?: Doc[]; marks?: { type: string }[]; text?: string };

/** What the small editor can draw: the plain Markdown blocks and marks a FAQ answer, a note or a card text is made of. */
const NODES = new Set(['doc', 'paragraph', 'text', 'hardBreak', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'codeBlock', 'horizontalRule']);
const MARKS = new Set(['bold', 'italic', 'strike', 'code', 'link']);

let converter: ReturnType<typeof createConverter> | null = null;
/** Plain Markdown, no site boxes and no MDX: the value is text the component renders, not part of the file's own syntax. */
const plain = () => (converter ??= createConverter({ packs: [] }));

/** True when every node and mark of `doc` is one the small editor has. */
export function drawable(doc: Doc): boolean {
  if (!NODES.has(doc.type)) return false;
  if (doc.marks?.some((m) => !MARKS.has(m.type))) return false;
  return (doc.content ?? []).every(drawable);
}

/** The document for `markdown`, or null when the small editor cannot draw all of it (or the text does not read). */
export function richDoc(markdown: string): Doc | null {
  try {
    const { frontmatter, doc } = plain().mdToDoc(markdown);
    // a value that opens with --- lines would be read as frontmatter: the Markdown is shown as it is
    return !frontmatter && drawable(doc as Doc) ? (doc as Doc) : null;
  } catch {
    return null;
  }
}

/** The Markdown of an edited document; `was` is the value before (its unchanged blocks are kept byte for byte). */
export function richMarkdown(doc: Doc, was: string): string {
  const out = plain().docToMd(doc as never, was);
  // the converter ends a file with a line break; a setting's value has none unless it had one
  return was.endsWith('\n') ? out : out.replace(/\n+$/, '');
}
