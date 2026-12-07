// The site's address and its countries or languages. Plain JavaScript, so astro.config.mjs, markstage.config.mjs and
// the pages all read the same values. CHANGE THESE FIRST when you start a site from this template.

/** The live address, with no path and no trailing slash. */
export const PRODUCTION_SITE = 'https://www.example.com';

// A test build may name its own host (SITE_ORIGIN=http://127.0.0.1:18241 npm run build), so canonical links,
// hreflang and sitemaps point at that host and a crawler can follow them. Unset, every build names production.
export const SITE = process.env.SITE_ORIGIN || PRODUCTION_SITE;

/**
 * One entry per copy of the site. The first with `default: true` lives at the root and is hreflang's x-default.
 * - code: the hreflang value (en-US, en-GB, fr ...)
 * - prefix: where the copy lives ('' is the root, '/en-gb' puts it under /en-gb/)
 * - label, variety: what the editor and the country picker call it
 * - ogLocale: the social card's locale
 * - words: the dictionary in src/i18n/ this copy's interface words come from
 * - spelling: a module that respells the source text for this copy when the site is built (optional)
 * - everyPage: true when this copy has every page (a regional copy); leave it out for a translated language that
 *   has only the pages someone translated
 */
export const LOCALES = [
  { code: 'en-US', prefix: '', default: true, label: 'United States', variety: 'US', ogLocale: 'en_US', words: 'en', everyPage: true },
  { code: 'en-GB', prefix: '/en-gb', label: 'United Kingdom', variety: 'British', ogLocale: 'en_GB', words: 'en', everyPage: true, spelling: './markstage/spelling-en-gb.ts' },
];

export const DEFAULT_LOCALE = LOCALES.find((l) => l.default) ?? LOCALES[0];

/** Astro's own locale ids are the codes in lower case ('en-us'). */
export const astroLocale = (code) => code.toLowerCase();
