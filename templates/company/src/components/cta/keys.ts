// The browser storage names the calls to action share. The contact form reads the same ones.

/** sessionStorage: the `data-cta-source` of the call to action clicked last in this visit */
export const CTA_SOURCE_KEY = 'site-cta-source';
/** sessionStorage: set once the visitor closes the sticky bar; it stays away for the rest of the visit */
export const STICKY_CLOSED_KEY = 'site-sticky-cta-closed';
/** localStorage: when the exit popup last opened (a number of milliseconds) */
export const EXIT_SHOWN_KEY = 'site-exit-popup-shown';
/** sessionStorage: the first page and the referrer of this visit, kept so the contact form can send them */
export const LANDING_KEY = 'site-landing-url';
export const REFERRER_KEY = 'site-referrer-url';

export function readStore(store: 'local' | 'session', key: string): string {
  try {
    return (store === 'local' ? localStorage : sessionStorage).getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function writeStore(store: 'local' | 'session', key: string, value: string): void {
  try {
    (store === 'local' ? localStorage : sessionStorage).setItem(key, value);
  } catch {
    // storage is blocked: the choice lasts for this page view only
  }
}

/** True on the contact page and the thank-you page, which never show the sticky bar or the exit popup. The dialog
 *  carries their addresses (quietPaths in paths.ts). */
export function onQuietPage(): boolean {
  const list = document.querySelector<HTMLElement>('[data-cta-dialog]')?.dataset.quietPaths ?? '';
  const here = location.pathname.replace(/\/?$/, '/');
  return list.split(' ').filter(Boolean).includes(here);
}
