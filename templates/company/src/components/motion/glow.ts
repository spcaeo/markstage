// The primary button's glow. The soft glow itself is CSS (src/styles/cta-glow.css). Here a button pulses twice,
// gently, and then rests: when the sticky bar first appears. Once per button per visit, and not at all with reduced
// motion (the glow stays, still).
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const done = new WeakSet<Element>();

/** Two soft pulses on `el`, once. */
export function pulseCta(el: Element | null | undefined): void {
  if (!el || done.has(el) || reduced()) return;
  done.add(el);
  el.classList.add('is-pulsing');
  el.addEventListener('animationend', () => el.classList.remove('is-pulsing'), { once: true });
}
