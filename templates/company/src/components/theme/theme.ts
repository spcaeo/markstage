// Light / Dark / System for the visitor. The choice is kept in localStorage ('site-theme'); BaseLayout's head script
// applies it before the first paint (data-theme on <html>), and System follows the computer's setting, live.
export type ThemeChoice = 'light' | 'dark' | 'system';
const KEY = 'site-theme';
const media = () => matchMedia('(prefers-color-scheme: dark)');

function stored(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function save(choice: ThemeChoice): void {
  try {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // a private window or blocked storage: the choice holds for this page only
  }
}

/** Sets data-theme (and the browser bar's colour); eases the change unless the visitor asks for less motion. */
function apply(choice: ThemeChoice, ease: boolean): void {
  const root = document.documentElement;
  const theme = choice === 'system' ? (media().matches ? 'dark' : 'light') : choice;
  if (root.dataset.theme === theme) return;
  const animate = ease && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (animate) root.classList.add('theme-switching');
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
  if (animate) setTimeout(() => root.classList.remove('theme-switching'), 260);
}

export function initTheme(): void {
  const groups = [...document.querySelectorAll<HTMLElement>('[data-theme-switch]')];
  const show = (choice: ThemeChoice) => {
    for (const g of groups) for (const input of g.querySelectorAll<HTMLInputElement>('input[type="radio"]')) input.checked = input.value === choice;
  };
  show(stored());
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
  for (const g of groups)
    g.addEventListener('change', (e) => {
      const choice = (e.target as HTMLInputElement).value as ThemeChoice;
      save(choice);
      apply(choice, true);
      show(choice);
    });
  media().addEventListener('change', () => {
    if (stored() === 'system') apply('system', true);
  });
  // another tab changed the choice
  addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    apply(stored(), true);
    show(stored());
  });
}
