// The one tick. Every tick the site draws comes from here: the bare check mark (the "copied" tick, in the colour of its
// parent) or a check mark in a round tint with a spoken name. Tick.astro draws it in pages; HTML built as text calls
// tickHtml() directly, so the two cannot drift apart.
const CHECK = '<path d="M20 6 9 17l-5-5"/>';

/** The check glyph as an SVG string; the same drawing as Lucide's "check". */
export const tickSvg = (size = 14) =>
  `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CHECK}</svg>`;

/** A tick as HTML. `circle` has a spoken name (default "Yes"); `glyph` is decorative. */
export function tickHtml({ variant = 'glyph', label = 'Yes', size = 14 } = {}) {
  return variant === 'circle' ? `<span class="mark mark--yes" role="img" aria-label="${label}"></span>` : tickSvg(size);
}
