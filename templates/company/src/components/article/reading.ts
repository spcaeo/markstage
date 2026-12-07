// The reading aids on an article: "N min left" in the side column and, in browsers without scroll-driven animation,
// the progress bar's width. Only runs on a page that has an article body.
export function initReading(): void {
  const body = document.querySelector<HTMLElement>('.post__body');
  if (!body) return;
  const left = document.querySelector<HTMLElement>('[data-read-left]');
  const bar = document.querySelector<HTMLElement>('[data-read-progress]');
  const total = Number(left?.dataset.minutes ?? 0);
  const label = left?.querySelector<HTMLElement>('[data-read-left-text]');
  const template = left?.dataset.template ?? '{n} min left';
  const done = left?.dataset.done ?? '';
  const scrollDriven = CSS.supports('animation-timeline: scroll()') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let queued = false;
  const update = () => {
    queued = false;
    const r = body.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (innerHeight * 0.4 - r.top) / r.height));
    if (bar && !scrollDriven) bar.style.transform = `scaleX(${f})`;
    if (left && label && total > 0) {
      const n = Math.ceil(total * (1 - f));
      label.textContent = n > 0 ? template.replace('{n}', String(n)) : done;
    }
  };
  addEventListener(
    'scroll',
    () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(update);
      }
    },
    { passive: true },
  );
  update();
}
