// The browser code of the page's chrome: the top menu (the folded menu on phones and the drop-downs), the theme switch
// and the copy buttons. Safe to call on a page that has none of them.
import { initTheme } from '../theme/theme';
import { initCopy } from '../ui/copy-open';

function initMenu(): void {
  const head = document.querySelector<HTMLElement>('[data-sitehead]');
  if (!head) return;
  const toggle = head.querySelector<HTMLButtonElement>('[data-sitehead-toggle]');
  const menu = head.querySelector<HTMLElement>('[data-sitehead-menu]');
  // the menu folds behind its button only from here on: if this script never runs, the menu stays open and usable
  if (toggle && menu) document.documentElement.classList.add('menu-ready');
  toggle?.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    menu?.classList.toggle('is-open', open);
  });

  // a drop-down closes on a click outside it, on Escape (focus goes back to its name) and when another one opens
  const groups = [...head.querySelectorAll<HTMLDetailsElement>('[data-sitehead-group]')];
  const closeAll = (except?: HTMLDetailsElement) => groups.forEach((g) => g !== except && g.removeAttribute('open'));
  groups.forEach((g) => g.addEventListener('toggle', () => g.open && closeAll(g)));
  document.addEventListener('click', (e) => {
    if (!groups.some((g) => g.contains(e.target as Node))) closeAll();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = groups.find((g) => g.open);
    if (open) {
      open.removeAttribute('open');
      open.querySelector('summary')?.focus();
    } else if (toggle?.getAttribute('aria-expanded') === 'true') {
      toggle.click();
      toggle.focus();
    }
  });
}

export function initChrome(): void {
  initMenu();
  initTheme();
  initCopy();
}
