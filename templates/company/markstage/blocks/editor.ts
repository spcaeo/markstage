// The article block pack of the company template, editor side: the boxes of an article (key takeaways, call to action,
// steps, key numbers, sources, a stacked table, a video and the FAQ) drawn on the canvas as the article page draws
// them. markdown.mjs is the same pack's Markdown side.
import { defineEditorPack } from '@markstage/editor/pack';
import { FaqBehaviors } from './behaviors';
import { decorate } from './decorations';
import { head } from './head';
import { INSERTER } from './inserter';
import { NODES } from './nodes';
import { BLOCKS } from './panels';
import { toContract, toEditor, toEditorContent } from './transform';

export default defineEditorPack({
  name: 'company-articles',
  nodes: NODES,
  extensions: [FaqBehaviors],
  blocks: BLOCKS,
  inserter: INSERTER,
  toEditor,
  toEditorContent,
  toContract,
  decorate,
  placeholder: (node) => (node.type.name === 'faqQuestion' ? 'Question' : null),
  head,
});
