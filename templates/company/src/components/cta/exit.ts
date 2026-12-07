// The exit popup: after the visitor has read a fifth of the page, when the pointer leaves through the top of the
// window, it opens once. At most once a day (the time is kept in localStorage), on desktop pointers only, never on the
// contact or thank-you page, and never over another dialog. Its button opens the booking dialog in its place.
import { closeOnBackdrop } from './dialog';
import { inEditorCanvas } from '../ui/editor-canvas';
import { EXIT_SHOWN_KEY, onQuietPage, readStore, writeStore } from './keys';

const DAY = 24 * 60 * 60 * 1000;
const DESKTOP = '(hover: hover) and (pointer: fine) and (min-width: 861px)';

export function initExit(): void {
  // inside the editor's canvas: stay out of the way, and do not use up the visitor's once-a-day popup
  if (inEditorCanvas()) return;
  const dlg = document.querySelector<HTMLDialogElement>('[data-exit]');
  if (!dlg) return;
  // the booking dialog opens in its place: this one closes first
  dlg.querySelector('[data-cta]')?.addEventListener('click', () => dlg.close());
  closeOnBackdrop(dlg);
  if (!matchMedia(DESKTOP).matches || onQuietPage()) return;
  const recentlyShown = () => Date.now() - Number(readStore('local', EXIT_SHOWN_KEY) || 0) < DAY;
  if (recentlyShown()) return;

  const onOut = (e: MouseEvent) => {
    // the pointer left the window through the top: no element it moved to, and it was at the very top edge
    if (e.relatedTarget || e.clientY > 0) return;
    if (document.querySelector('dialog[open]')) return;
    document.removeEventListener('mouseout', onOut);
    writeStore('local', EXIT_SHOWN_KEY, String(Date.now()));
    dlg.showModal();
  };
  const onScroll = () => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    if (room > 0 && window.scrollY / room > 0.2) {
      removeEventListener('scroll', onScroll);
      document.addEventListener('mouseout', onOut);
    }
  };
  addEventListener('scroll', onScroll, { passive: true });
}
