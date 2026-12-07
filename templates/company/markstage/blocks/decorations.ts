// Canvas-only marks that the site's build adds as markup (lib/article/parts.ts), drawn as decorations so the document
// stays as the Markdown has it: a heading's copy-link button, which takes room and so keeps long headings wrapping
// the same on the canvas as on the page.
import { Decoration, type PMNode } from '@markstage/editor/pack';

const headingLink = () => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'h-link';
  b.tabIndex = -1;
  b.contentEditable = 'false';
  b.setAttribute('aria-hidden', 'true');
  b.innerHTML = '<span class="h-link__i"></span>';
  return b;
};

/** Draws the decorations of one node (the pack's `decorate`). */
export function decorate(node: PMNode, pos: number, decos: Decoration[]): void {
  if (node.type.name === 'heading' && (node.attrs.level === 2 || node.attrs.level === 3) && node.textContent.trim()) {
    decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'has-link' }));
    decos.push(Decoration.widget(pos + node.nodeSize - 1, headingLink, { side: 1, key: 'h-link', ignoreSelection: true }));
  }
}
