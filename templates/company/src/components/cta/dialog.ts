// The booking dialog's behaviour: every element with `data-cta` opens it. A plain click only: Ctrl, Cmd, Shift, Alt
// and middle clicks keep their normal behaviour (a link opens in a new tab). Escape and a click on the dimmed page
// close it. The element may name a service (`data-cta-service`); else the page's own is used.
import { CTA_SOURCE_KEY, writeStore } from './keys';

/** The message link with `service` set (or removed), every other part of its address kept. */
function withService(href: string, service: string): string {
  const url = new URL(href, location.href);
  if (service) url.searchParams.set('service', service);
  else url.searchParams.delete('service');
  return url.pathname + url.search;
}

/** Closes `dlg` on a click on the dimmed page: outside the panel (the panel's own padding is part of the dialog). */
export function closeOnBackdrop(dlg: HTMLDialogElement): void {
  dlg.addEventListener('click', (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
  });
}

export function initDialog(): void {
  const dlg = document.querySelector<HTMLDialogElement>('[data-cta-dialog]');
  if (!dlg) return;
  const message = dlg.querySelector<HTMLAnchorElement>('[data-cta-message]');
  const messageHref = message?.getAttribute('href') ?? '';
  const pageService = dlg.dataset.service ?? '';

  const open = (from: Element) => {
    // another dialog (the exit popup) gives way: one at a time
    document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d !== dlg && d.close());
    if (message && messageHref) message.setAttribute('href', withService(messageHref, (from as HTMLElement).dataset.ctaService ?? pageService));
    if (!dlg.open) dlg.showModal();
  };

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const el = (e.target as Element | null)?.closest?.('[data-cta]');
    if (!el || dlg.contains(el)) return;
    const source = el.getAttribute('data-cta-source');
    if (source) writeStore('session', CTA_SOURCE_KEY, source);
    e.preventDefault();
    open(el);
  });

  closeOnBackdrop(dlg);

  // the calendar opens in a new tab: the dialog has done its job
  dlg.querySelector('[data-cta-book]')?.addEventListener('click', () => dlg.close());

  // on the contact page the form is already here: close the dialog and put the cursor in it
  message?.addEventListener('click', (e) => {
    const form = document.querySelector<HTMLFormElement>('[data-contact-form]');
    if (!form) return;
    e.preventDefault();
    dlg.close();
    form.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    form.querySelector<HTMLInputElement>('input[name="name"]')?.focus({ preventScroll: true });
  });
}
