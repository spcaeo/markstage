// "On this page": marks the entry whose section is being read. The line sits 30% down the window: the last heading
// above it is the one in view; at the very bottom of the page the last entry wins even when its section is short.
export function initToc(): void {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-toc-link]')];
  if (!links.length) return;
  const targets = links.map((a) => document.getElementById(a.dataset.tocLink ?? '')).filter((el): el is HTMLElement => el !== null);
  if (!targets.length) return;

  let current = '';
  // until the reader has touched the page nothing scrolls on its own: the side list stays at its top
  let reading = false;
  for (const input of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(input, () => (reading = true), { once: true, passive: true });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const setActive = (id: string) => {
    if (id === current) return;
    current = id;
    for (const a of links) {
      const on = a.dataset.tocLink === id;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    }
    // keep the active entry in view inside the list's own scroll box; never the window
    const link = links.find((a) => a.dataset.tocLink === id);
    const box = link?.closest<HTMLElement>('[data-toc-scroll]');
    if (!link || !box || box.scrollHeight <= box.clientHeight || !(reading || window.scrollY > 0)) return;
    const l = link.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const gap = 24;
    const delta = l.top < b.top + gap ? l.top - b.top - gap : l.bottom > b.bottom - gap ? l.bottom - b.bottom + gap : 0;
    if (delta) box.scrollTo({ top: box.scrollTop + delta, behavior: reading && !reduce ? 'smooth' : 'instant' });
  };

  let ticking = false;
  const update = () => {
    ticking = false;
    const line = window.innerHeight * 0.3;
    let active = targets[0].id;
    for (const t of targets) {
      if (t.getBoundingClientRect().top - line <= 0) active = t.id;
      else break;
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) active = targets[targets.length - 1].id;
    setActive(active);
  };
  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  update();
}
