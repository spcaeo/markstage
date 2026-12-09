// The `footer` part of the head settings: the ready-made parts a site puts in its footer (docs/HEAD-KIT.md "Footer
// parts"), each on by default with one switch to turn it off, and their words, so the owner edits and translates them
// in Site settings → Footer instead of in the site's code:
//   builtWith  "Built with Markstage", a link to the project page (<BuiltWith /> from @markstage/astro)
//   readAs     "Read as: Human | Agent (Markdown)", a link to the page's Markdown copy (<ReadAs />)
// The words of another locale of the site go under `translations.<locale code>`, part by part; a word left out there is
// the main one. Pure; head.mjs's readHead() calls readFooter().

/** The project page the credit links to (the same address as the README's and the docs site's). */
export const PROJECT_URL = 'https://spcaeo.github.io/markstage/';

export const FOOTER_DEFAULTS = Object.freeze({
  builtWith: Object.freeze({ enabled: true, text: 'Built with Markstage' }),
  readAs: Object.freeze({ enabled: true, label: 'Read as', human: 'Human', agent: 'Agent (Markdown)', noCopy: 'This page has no Markdown copy.' }),
  translations: Object.freeze({}),
});

/** Each part's words with their words for the editor: label, hint and the longest a word may be. */
export const FOOTER_FIELDS = Object.freeze({
  builtWith: Object.freeze({
    text: Object.freeze({ label: 'Words of the link', hint: 'What the credit says. It links to the Markstage project page and opens in a new tab.', max: 80 }),
  }),
  readAs: Object.freeze({
    label: Object.freeze({ label: 'Name of the choice', hint: 'The words before the two choices, such as “Read as”.', max: 40 }),
    human: Object.freeze({ label: 'This page', hint: 'The choice people are on: the page itself.', max: 40 }),
    agent: Object.freeze({ label: 'The Markdown copy', hint: 'The link to the page’s Markdown copy, the plain text AI tools and agents read.', max: 40 }),
    noCopy: Object.freeze({ label: 'When a page has no copy', hint: 'Said on a page with no Markdown copy (a page hidden from search engines, the 404 page), where the Markdown choice is plain text.', max: 120 }),
  }),
});

/** The parts, with the words of each (every key but `enabled`). */
export const FOOTER_PARTS = Object.freeze(Object.fromEntries(Object.entries(FOOTER_FIELDS).map(([part, words]) => [part, Object.freeze(Object.keys(words))])));

const LOCALE = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,2}$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const PART_NAMES = () => Object.keys(FOOTER_PARTS).join(', ');

/** The footer settings with every default filled in (a fresh copy). */
export const footerDefaults = () => ({ ...Object.fromEntries(Object.entries(FOOTER_DEFAULTS).filter(([k]) => k !== 'translations').map(([k, v]) => [k, { ...v }])), translations: {} });

/** One part's words from `raw` into `into`; `at` is the path the problems are named by. */
function readWords(raw, part, into, at, bad, { enabled }) {
  if (!isObj(raw)) return bad(at, `${at} must be an object.`);
  const words = FOOTER_PARTS[part];
  const known = enabled ? ['enabled', ...words] : words;
  for (const k of Object.keys(raw)) if (!known.includes(k)) bad(`${at}.${k}`, `“${k}” is not a setting here (${known.join(', ')}).`);
  if (enabled && raw.enabled !== undefined) {
    if (typeof raw.enabled !== 'boolean') bad(`${at}.enabled`, `${at}.enabled must be true or false.`);
    else into.enabled = raw.enabled;
  }
  for (const k of words) {
    const v = raw[k];
    if (v === undefined || v === null) continue;
    const f = FOOTER_FIELDS[part][k];
    if (typeof v !== 'string') {
      bad(`${at}.${k}`, `${f.label} must be text.`);
      continue;
    }
    const t = v.replace(/\s+/g, ' ').trim();
    if (t.length > f.max) bad(`${at}.${k}`, `${f.label} is longer than ${f.max} characters.`);
    // an empty word is the default: to show nothing, the part's switch turns it off
    else if (t) into[k] = t;
  }
}

/**
 * `raw` (the file's `footer`) checked into `footer` (footerDefaults(), updated); problems go to `bad(path, message)`.
 * `locales` are the site's locale codes: a translation may only name those (any code when the site has none listed).
 */
export function readFooter(raw, footer, bad, { locales = [] } = {}) {
  if (raw === undefined) return;
  if (!isObj(raw)) return bad('footer', 'footer must be an object.');
  for (const k of Object.keys(raw)) if (!(k in FOOTER_PARTS) && k !== 'translations') bad(`footer.${k}`, `“${k}” is not a footer part (${PART_NAMES()}, translations).`);
  for (const part of Object.keys(FOOTER_PARTS)) if (raw[part] !== undefined) readWords(raw[part], part, footer[part], `footer.${part}`, bad, { enabled: true });
  if (raw.translations === undefined) return;
  if (!isObj(raw.translations)) return bad('footer.translations', 'translations must be an object: { "fr-CA": { … } }.');
  for (const [code, t] of Object.entries(raw.translations)) {
    const at = `footer.translations.${code}`;
    if (!LOCALE.test(code)) {
      bad(at, `“${code}” is not a language such as fr-CA.`);
      continue;
    }
    if (locales.length && !locales.includes(code)) {
      bad(at, `The site has no locale “${code}” (${locales.join(', ')}).`);
      continue;
    }
    if (!isObj(t)) {
      bad(at, `${at} must be an object.`);
      continue;
    }
    const out = {};
    for (const k of Object.keys(t)) {
      if (!(k in FOOTER_PARTS)) {
        bad(`${at}.${k}`, `“${k}” is not a footer part (${PART_NAMES()}).`);
        continue;
      }
      const words = {};
      readWords(t[k], k, words, `${at}.${k}`, bad, { enabled: false });
      if (Object.keys(words).length) out[k] = words;
    }
    if (Object.keys(out).length) footer.translations[code] = out;
  }
}

/**
 * The footer parts as one page shows them: each part's switch and its words in the page's locale (`code`), a word the
 * translation leaves out taken from the main words.
 */
export function footerWords(footer, code = '') {
  const f = footer ?? footerDefaults();
  const t = (code && f.translations?.[code]) || {};
  return Object.fromEntries(Object.keys(FOOTER_PARTS).map((part) => [part, { ...FOOTER_DEFAULTS[part], ...f[part], ...(t[part] ?? {}) }]));
}
