// The text box a change comes from, for draft-view.ts: while somebody types in a box of the editor (a panel field, a
// page setting), the page is not drawn for it until they leave the box. A click, a drop or an undo comes from none.
const TEXT = /^(?:text|search|url|email|tel|number|password|)$/;
const isBox = (el: Element | null): el is HTMLElement => !!el && (el.localName === 'textarea' || (el.localName === 'input' && TEXT.test((el.getAttribute('type') ?? '').toLowerCase())) || (el as HTMLElement).isContentEditable);

export function typedBox(win: Window = window): { now: () => { left: () => boolean } | null; destroy: () => void } {
  const doc = win.document;
  let from: HTMLElement | null = null;
  const onInput = (e: Event) => {
    from = isBox(e.target as Element | null) ? (e.target as HTMLElement) : null;
    // the change it makes is made while the event is handled
    win.setTimeout(() => (from = null), 0);
  };
  doc.addEventListener('input', onInput, true);
  return {
    now: () => {
      const el = from;
      return el && { left: () => !el.isConnected || doc.activeElement !== el };
    },
    destroy: () => doc.removeEventListener('input', onInput, true),
  };
}
