// Edge shadows on scrollable tables: data-scroll-start / data-scroll-end on the box say there is more to the left /
// right, and CSS draws a shadow on that edge. A table that fits needs no sideways scroll (data-fits).
export function initTableScroll(): void {
  for (const box of document.querySelectorAll<HTMLElement>('[data-table-box]')) {
    const wrap = box.querySelector<HTMLElement>('.table-wrap');
    if (!wrap) continue;
    const update = () => {
      const max = wrap.scrollWidth - wrap.clientWidth;
      box.toggleAttribute('data-scroll-start', max > 1 && wrap.scrollLeft > 1);
      box.toggleAttribute('data-scroll-end', max > 1 && wrap.scrollLeft < max - 1);
      box.toggleAttribute('data-fits', max <= 1);
      // the first column stays put on a wide table: the left shadow starts after it, not over it
      const first = box.classList.contains('table-box--sticky') ? wrap.querySelector<HTMLElement>('tr > :first-child') : null;
      if (first) box.style.setProperty('--sticky-w', `${first.offsetWidth + 1}px`);
    };
    // the hint goes for good once the reader has scrolled this table
    wrap.addEventListener('scroll', () => wrap.scrollLeft > 1 && box.setAttribute('data-scrolled', ''), { passive: true });
    wrap.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(wrap);
    update();
  }
}
