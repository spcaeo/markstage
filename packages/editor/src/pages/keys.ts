// The editor's keys, after the person clicked the page. The page is a frame: once it has the keyboard, a key pressed
// there never reaches the editor's own window, so ⌘Z (and the other keys the editor owns) did nothing. The page agent
// sends such a key up (page:key, agent.ts) and the editor answers it here as if it had been pressed on the editor
// itself, so the same handlers run: the page's undo and redo (index.ts), the search (⌘K) and the guide (?)
// (shortcuts.ts). ⌘S is not here: a page can say it but not prove it, so it only hands the keyboard back (index.ts).
// While text is typed on the page itself the browser's own undo has the key, and nothing is sent.
export type PageKey = 's' | 'z' | 'y' | 'k' | '?';

/** The keys the page sends up besides ⌘S. */
const FORWARDED = new Set<PageKey>(['z', 'y', 'k', '?']);
export const isPageKey = (k: unknown): k is PageKey => k === 's' || FORWARDED.has(k as PageKey);

/** Page side: the key a press stands for when the editor owns it (⌘Z, ⇧⌘Z, Ctrl+Y, ⌘K, ?), else null. */
export function editorKey(e: KeyboardEvent): Exclude<PageKey, 's'> | null {
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && !e.altKey) return k === 'z' || k === 'k' || (k === 'y' && e.ctrlKey) ? k : null;
  return e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey ? '?' : null;
}

/** Page side: the key goes to a control of the page itself (a form field, text being edited), which keeps it. */
export const onPageControl = (t: EventTarget | null): boolean => !!(t as Element | null)?.closest?.('input, textarea, select, [contenteditable]');

/** Editor side: presses the key on the editor (its window handlers take it), unless a dialog is open over it. */
export function pressOnEditor(key: Exclude<PageKey, 's'>, shift: boolean): void {
  if (document.querySelector('dialog[open]')) return;
  const cmd = key !== '?';
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: shift && key === 'z' ? 'Z' : key, code: key === '?' ? 'Slash' : `Key${key.toUpperCase()}`, ctrlKey: cmd, shiftKey: shift || key === '?', bubbles: true, cancelable: true }));
}
