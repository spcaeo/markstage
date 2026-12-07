// Small behaviours of the article's parts: "Expand all" on the FAQ and the author's "Read more". (The copy-link buttons
// on headings are the site's shared copy control, ui/copy-open.ts.) Each does nothing on a page without its part.
// "Expand all" / "Collapse all": opens or closes every question; the label follows what a click will do
function initFaq() {
  for (const faq of document.querySelectorAll<HTMLElement>('[data-faq]')) {
    const btn = faq.querySelector<HTMLButtonElement>('[data-faq-all]');
    const label = btn?.querySelector('span');
    const items = [...faq.querySelectorAll<HTMLDetailsElement>('details')];
    if (!btn || !label) continue;
    const sync = () => {
      const allOpen = items.every((d) => d.open);
      label.textContent = (allOpen ? btn.dataset.collapse : btn.dataset.expand) ?? '';
      btn.setAttribute('aria-expanded', String(allOpen));
    };
    btn.addEventListener('click', () => {
      const open = !items.every((d) => d.open);
      for (const d of items) d.open = open;
      sync();
    });
    for (const d of items) d.addEventListener('toggle', sync);
    sync();
  }
}

// the author's bio: its first whole sentences, "Read more" shows the rest
function initAuthorBio() {
  for (const bio of document.querySelectorAll<HTMLElement>('[data-bio]')) {
    const btn = bio.parentElement?.querySelector<HTMLButtonElement>('[data-bio-more]');
    if (!btn) continue;
    btn.hidden = false;
    btn.addEventListener('click', () => {
      const open = bio.classList.toggle('is-clamped') === false;
      btn.textContent = (open ? btn.dataset.less : btn.dataset.more) ?? '';
      btn.setAttribute('aria-expanded', String(open));
    });
  }
}

export function initArticleParts(): void {
  initFaq();
  initAuthorBio();
}
