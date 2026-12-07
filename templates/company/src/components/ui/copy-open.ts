// The browser half of the one shared copy control (CopyOpen.astro, copy-html.mjs): the only code of the site that talks
// to the clipboard. A click on anything with `data-copy` copies that text and marks the button `data-done` for 1.5 s,
// which swaps its copy icon for the tick (base.css). Never on a form field or a secret.
const DONE_MS = 1500;
let started = false;

export function initCopy(): void {
  if (started) return;
  started = true;
  document.addEventListener('click', async (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-copy]');
    if (!btn) return;
    const text = btn.dataset.copy ?? '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    btn.setAttribute('data-done', '');
    window.setTimeout(() => btn.removeAttribute('data-done'), DONE_MS);
  });
}
