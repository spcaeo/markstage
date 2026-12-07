// The document (what markdown.mjs reads and writes) <-> the editor's shapes for the article boxes: inside the editor a
// run of FAQs is one `faqGroup` whose items start with a `faqQuestion`. The call-to-action card edits its one
// paragraph directly (inlineBody in panels.ts); everything else is the document as is.
import type { JSONContent } from '@markstage/editor/pack';

const textOf = (n?: JSONContent): string => (n?.text ?? '') + (n?.content ?? []).map(textOf).join('');

/** Runs of 2+ top-level FAQs become one group (as lib/article/faq.ts draws them). */
export function toEditorContent(blocks: JSONContent[], parent: string): JSONContent[] {
  if (parent !== 'doc') return blocks;
  const out: JSONContent[] = [];
  for (let i = 0; i < blocks.length; ) {
    if (blocks[i].type === 'faq' && blocks[i + 1]?.type === 'faq') {
      const run: JSONContent[] = [];
      while (blocks[i]?.type === 'faq') run.push(blocks[i++]);
      out.push({ type: 'faqGroup', content: run });
    } else out.push(blocks[i++]);
  }
  return out;
}

/** One node, its children already converted. */
export function toEditor(n: JSONContent): JSONContent | null {
  if (n.type === 'faq') {
    const q = String(n.attrs?.question ?? '');
    const { question: _q, ...attrs } = n.attrs ?? {};
    return {
      ...n,
      attrs,
      content: [{ type: 'faqQuestion', content: q ? [{ type: 'text', text: q }] : [] }, ...(n.content?.length ? n.content : [{ type: 'paragraph' }])],
    };
  }
  return null;
}

/** One node of the editor -> the document (its children are converted after). */
export function toContract(n: JSONContent): JSONContent[] | JSONContent | null {
  if (n.type === 'faqGroup') return n.content ?? [];
  if (n.type === 'faq') {
    const [q, ...rest] = n.content ?? [];
    return { ...n, attrs: { ...n.attrs, question: textOf(q).trim() }, content: rest };
  }
  return null;
}
