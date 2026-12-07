// Editing rules for the FAQ boxes: FAQ runs stay grouped as the site groups them; Enter in a question goes to its
// answer; the round + / × folds an answer; moving into a FAQ opens it. (A click on any box's frame selecting the box
// is the editor's own rule.)
import { Extension, Plugin, TextSelection, liftTarget, type PMNode, type Transaction } from '@markstage/editor/pack';

const isFaq = (n: PMNode | null | undefined) => n?.type.name === 'faq' || n?.type.name === 'faqGroup';

/** One fix per call (wrap a lone FAQ next to another, join two groups, unwrap a group of one); false when stable. */
function fixFaqs(tr: Transaction): boolean {
  const doc = tr.doc;
  const group = doc.type.schema.nodes.faqGroup;
  let pos = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const a = doc.child(i);
    const b = i + 1 < doc.childCount ? doc.child(i + 1) : null;
    if (isFaq(a) && isFaq(b)) {
      const bPos = pos + a.nodeSize;
      if (a.type.name === 'faq') {
        const range = doc.resolve(pos).blockRange(doc.resolve(pos + a.nodeSize));
        if (range) tr.wrap(range, [{ type: group }]);
      } else if (b!.type.name === 'faq') {
        const range = doc.resolve(bPos).blockRange(doc.resolve(bPos + b!.nodeSize));
        if (range) tr.wrap(range, [{ type: group }]);
      } else tr.join(bPos);
      return true;
    }
    if (a.type.name === 'faqGroup' && a.childCount === 1) {
      const range = doc.resolve(pos + 1).blockRange(doc.resolve(pos + a.nodeSize - 1));
      const target = range && liftTarget(range);
      if (range && target !== null && target !== undefined) {
        tr.lift(range, target);
        return true;
      }
    }
    pos += a.nodeSize;
  }
  return false;
}

export const FaqBehaviors = Extension.create({
  name: 'faqBehaviors',
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parent.type.name !== 'faqQuestion') return false;
        // to the start of the answer
        const after = $from.after();
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(after + 1))).scrollIntoView());
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        // the writer moved into another FAQ: open it, as a click on a question does on the page
        view() {
          let last = -1;
          return {
            update(view) {
              const { $from } = view.state.selection;
              let pos = -1;
              for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'faq') pos = $from.before(d);
              if (pos !== last && pos >= 0) {
                const dom = view.nodeDOM(pos) as HTMLDetailsElement | null;
                if (dom && !dom.open) dom.open = true;
              }
              last = pos;
            },
          };
        },
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.docChanged)) return null;
          const tr = state.tr;
          for (let i = 0; i < 20 && fixFaqs(tr); i++);
          return tr.docChanged ? tr : null;
        },
        props: {
          handleDOMEvents: {
            mousedown(_view, e) {
              const t = e.target as Element;
              if (t.closest?.('[data-ms-field]')) return false;
              // the round + / × at the right of a FAQ question folds or unfolds the answer
              const summary = t.closest?.('summary');
              if (summary && e.clientX > summary.getBoundingClientRect().right - 48) {
                e.preventDefault();
                const details = summary.parentElement as HTMLDetailsElement;
                details.open = !details.open;
                return true;
              }
              return false;
            },
            click(_view, e) {
              // a click in a FAQ question edits it (and opens it, see view() below); only the round + / × on the
              // right folds the answer
              const summary = (e.target as Element).closest?.('summary');
              if (!summary) return false;
              e.preventDefault();
              return false;
            },
          },
        },
      }),
    ];
  },
});
