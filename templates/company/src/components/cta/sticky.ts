// The sticky bar: IntersectionObservers only, no scroll listener for showing it. It shows once the page's title has
// scrolled above the window, and hides while any call-to-action band (`data-cta-band`) is on screen, while a dialog is
// open, on the contact and thank-you pages, and for the rest of the visit once it has been closed.
import { pulseCta } from '../motion/glow';
import { inEditorCanvas } from '../ui/editor-canvas';
import { STICKY_CLOSED_KEY, onQuietPage, readStore, writeStore } from './keys';

export function initSticky(): void {
  if (inEditorCanvas()) return; // the editor's canvas shows the page without its pop-ups
  const bar = document.querySelector<HTMLElement>('[data-sticky-cta]');
  if (!bar || !('IntersectionObserver' in window)) return;
  if (readStore('session', STICKY_CLOSED_KEY) === '1' || onQuietPage()) return;
  const title = document.querySelector('main h1');
  if (!title) return;

  let pastTitle = false;
  let closed = false;
  let viewed = false;
  const inView = new Set<Element>();

  // reading progress: how far down the page the visitor is, as a 0 to 1 custom property on the bar
  let frame = 0;
  const progress = () => {
    frame = 0;
    const room = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.setProperty('--scta-p', room > 0 ? String(Math.min(1, Math.max(0, window.scrollY / room))) : '0');
  };
  addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(progress); }, { passive: true });

  const update = () => {
    const show = pastTitle && !closed && inView.size === 0 && !document.querySelector('dialog[open]');
    bar.hidden = false;
    bar.classList.toggle('is-on', show);
    bar.toggleAttribute('inert', !show);
    document.documentElement.classList.toggle('has-sticky-cta', show);
    if (show) progress();
    if (show && !viewed) {
      viewed = true;
      pulseCta(bar.querySelector('.scta__btn')); // two gentle pulses as the bar first appears
    }
  };

  new IntersectionObserver(([e]) => {
    pastTitle = !e.isIntersecting && e.boundingClientRect.top < 0;
    update();
  }).observe(title);

  const bands = new IntersectionObserver((entries) => {
    for (const e of entries) e.isIntersecting ? inView.add(e.target) : inView.delete(e.target);
    update();
  });
  document.querySelectorAll('[data-cta-band]').forEach((b) => bands.observe(b));

  // a dialog opening or closing changes `open` on it: look again
  const dialogs = new MutationObserver(update);
  document.querySelectorAll('dialog').forEach((d) => dialogs.observe(d, { attributes: true, attributeFilter: ['open'] }));

  const close = () => {
    if (closed) return;
    closed = true;
    // keyboard users: the focus would be lost inside the now inert bar
    if (bar.contains(document.activeElement)) document.querySelector<HTMLElement>('#content')?.focus({ preventScroll: true });
    writeStore('session', STICKY_CLOSED_KEY, '1');
    update();
  };
  bar.querySelector('[data-sticky-cta-close]')?.addEventListener('click', close);
  bar.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
}
