// Which links carry the small boxed + marker and open a link card. base.css draws the marker with the same
// opt-outs (LC_SKIP); components/article/link-cards.ts opens the card on LC_LINKS.

/** The opt-out: a link matching this carries no marker and opens no card. */
export const LC_SKIP = '[data-no-lc], [data-no-lc] a, nav a, .btn, .button, :has(img, picture)';

/** Links that open a link card (internal and outside). */
export const LC_LINKS = `main a[href]:not(${LC_SKIP})`;
