// Starts the motion hooks: `data-reveal` fades a block in once as it enters the window,
// `data-count="830"` (with optional `data-decimals="1"`) counts a number up when it is seen, and `data-sweep` runs a
// light sweep across a card when it is seen. With reduced motion every one of them shows its end state at once. The
// reveal's own look (and the `reveal-on` class that switches it on) is in base.css, the rest in styles/cta-motion.css. Safe on a page that has none of them.
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fades [data-reveal] blocks in as they enter the window. The blocks start hidden only through the `reveal-on` class
 *  this function puts on <html> (base.css), as its last step and in the same task that shows the blocks already on
 *  screen, so a page whose script never loads, or stops before this point, shows every block. */
function initReveal(): void {
  const els = document.querySelectorAll<HTMLElement>('[data-reveal]');
  if (!els.length) return;
  if (!('IntersectionObserver' in window) || reduced()) {
    els.forEach((el) => el.classList.add('is-in'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.01 },
  );
  const fold = window.innerHeight;
  const waiting: HTMLElement[] = [];
  els.forEach((el) => {
    // already on screen when the page loads: shown at once, with no flash
    if (el.getBoundingClientRect().top < fold) el.classList.add('is-in');
    else {
      io.observe(el);
      waiting.push(el);
    }
  });
  // switch hiding on without a fade: the blocks below the fold start hidden, they do not fade out of sight
  waiting.forEach((el) => (el.style.transition = 'none'));
  document.documentElement.classList.add('reveal-on');
  void document.documentElement.offsetWidth; // apply the hidden state now, while the transition is off
  waiting.forEach((el) => el.style.removeProperty('transition'));
}

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

/** The number in `text` that `end` is the count of: the one with that value, else the first. */
function find(text: string, end: number): RegExpMatchArray | undefined {
  const all = [...text.matchAll(NUMBER)];
  return all.find((m) => Number(m[0].replace(/,/g, '')) === end) ?? all[0];
}

/** `value` with `decimals` places, and thousands commas when the final text had them. */
function format(value: number, decimals: number, grouped: boolean): string {
  const [whole, fraction] = value.toFixed(decimals).split('.');
  return (grouped ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole) + (fraction ? `.${fraction}` : '');
}

/** Counts [data-count] numbers up from 0 once, when they are seen. The page is built with the final number, so it
 *  reads right without a script and with reduced motion. */
function initCount(): void {
  const nums = document.querySelectorAll<HTMLElement>('[data-count]:not([data-counted])');
  // not in the editor's canvas (the page in a frame), where the figure is a field being edited
  if (!nums.length || window.top !== window || !('IntersectionObserver' in window) || reduced()) return;
  const run = (el: HTMLElement) => {
    const end = Number(el.dataset.count);
    const text = el.textContent ?? '';
    const found = find(text, end);
    if (!found || !Number.isFinite(end) || el.children.length) return;
    const decimals = Number(el.dataset.decimals ?? (found[0].split('.')[1]?.length ?? 0));
    const grouped = found[0].includes(',');
    const before = text.slice(0, found.index ?? 0);
    const after = text.slice((found.index ?? 0) + found[0].length);
    // the final text stays (invisible) so the width is right from the first frame; the counting text sits over it
    const final = document.createElement('span');
    final.className = 'count__final';
    final.textContent = text;
    const live = document.createElement('span');
    live.className = 'count__live';
    live.setAttribute('aria-hidden', 'true');
    el.textContent = '';
    el.classList.add('is-counting');
    el.append(final, live);
    const start = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / 1100);
      live.textContent = before + format(end * (1 - (1 - k) ** 3), decimals, grouped) + after;
      if (k < 1) requestAnimationFrame(tick);
      else {
        el.textContent = text;
        el.classList.remove('is-counting');
      }
    };
    requestAnimationFrame(tick);
  };
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        run(e.target as HTMLElement);
      }
    },
    { threshold: 0.6 },
  );
  nums.forEach((n) => {
    n.dataset.counted = '';
    io.observe(n);
  });
}

/** Runs the light sweep of [data-sweep] cards once, when about half of the card is on screen. */
function initSweep(): void {
  const cards = document.querySelectorAll<HTMLElement>('[data-sweep]');
  if (!cards.length || !('IntersectionObserver' in window) || reduced()) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-swept');
        io.unobserve(e.target);
      }
    },
    { threshold: 0.5 },
  );
  cards.forEach((c) => io.observe(c));
}

export function initMotion(): void {
  initReveal();
  initCount();
  initSweep();
}
