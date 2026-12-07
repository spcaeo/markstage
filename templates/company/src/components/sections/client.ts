// The browser code of the sections: the timeline's line fills as the reader scrolls past each step, and the step the
// address names (#hash) opens. With reduced motion the line is simply full and nothing moves. Safe on a page with no
// timeline.
export function initSections(): void {
  document.querySelectorAll<HTMLElement>('[data-tl]').forEach((root) => {
    const fill = root.querySelector<HTMLElement>('[data-tl-fill]');
    const steps = [...root.querySelectorAll<HTMLElement>('[data-tl-step]')];
    root.querySelectorAll<HTMLDetailsElement>('details').forEach((d) =>
      d.addEventListener('toggle', () => {
        if (d.open && location.hash !== `#${d.id}`) history.replaceState(history.state, '', `${location.pathname}${location.search}#${d.id}`);
      }),
    );
    const hit = location.hash ? root.querySelector<HTMLDetailsElement>(`details${CSS.escape(location.hash)}`) : null;
    if (hit) hit.open = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !fill) {
      root.classList.add('is-static');
      steps.forEach((s) => s.classList.add('is-reached'));
      return;
    }
    root.classList.add('is-live');
    let ticking = false;
    const update = () => {
      ticking = false;
      const r = root.getBoundingClientRect();
      const line = innerHeight * 0.6; // the reading line: 60% down the window
      const k = Math.min(1, Math.max(0, (line - r.top) / Math.max(1, r.height)));
      fill.style.transform = `scaleY(${k.toFixed(4)})`;
      steps.forEach((s) => s.classList.toggle('is-reached', s.getBoundingClientRect().top + 14 <= line));
    };
    const on = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    };
    addEventListener('scroll', on, { passive: true });
    addEventListener('resize', on);
    root.addEventListener('toggle', on, true);
    update();
  });
}
