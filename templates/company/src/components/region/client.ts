// The region banner's browser code: suggest the visitor's own copy from their browser's languages, remember a
// dismissal, never redirect. Safe on any page: with no banner it does nothing.
import { pickRegion } from '../../lib/locale/pick.mjs';
import { inEditorCanvas } from '../ui/editor-canvas';

const KEY = 'site-region';
const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
const remember = () => {
  try {
    localStorage.setItem(KEY, 'seen');
  } catch {
    /* a browser that keeps nothing: the banner may return on the next page, which is harmless */
  }
};

export function initRegion() {
  if (inEditorCanvas()) return; // the editor's canvas shows the page without its banner, and keeps no answer
  // choosing a copy by hand (the picker or the banner's link) counts as an answer: stop suggesting, and keep the
  // visitor's place: the same query and #hash on the other copy (the link is read after this handler runs)
  document.addEventListener('click', (e) => {
    const link = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[data-region-link]');
    if (!link) return;
    remember();
    if (!/[?#]/.test(link.getAttribute('href') ?? '')) link.href = link.href + location.search + location.hash;
  });
  const banner = document.querySelector<HTMLElement>('[data-region-banner]');
  if (!banner || read()) return;
  const codes = (banner.dataset.codes ?? '').split(',').filter(Boolean);
  const wanted = pickRegion(navigator.languages?.length ? navigator.languages : [navigator.language], codes, banner.dataset.current ?? '');
  const offer = wanted ? banner.querySelector<HTMLElement>(`[data-region-offer][data-code="${wanted}"]`) : null;
  if (!offer) return;
  offer.hidden = false;
  banner.hidden = false;
  banner.dataset.shown = '';
  banner.querySelector('[data-region-dismiss]')?.addEventListener('click', () => {
    remember();
    banner.hidden = true;
  });
}
