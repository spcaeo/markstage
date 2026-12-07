// A search description for a page or post that has none: the start of its own text, cut cleanly. Pure functions, so the
// layouts and the tests can use them on any piece of HTML.

/** About how long a search result's description is shown. */
export const DESCRIPTION_LENGTH = 155;

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#039;': "'", '&rsquo;': '’', '&lsquo;': '‘', '&mdash;': '—', '&ndash;': '–' };
const plain = (html) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z]+;|&#0?39;/gi, (e) => ENTITIES[e.toLowerCase()] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Parts of an article that are not its opening words: boxes, figures, code, tables, lists, scripts. */
const NOT_PROSE = /<(aside|figure|details|pre|table|ul|ol|blockquote|script|style|nav|header)\b[\s\S]*?<\/\1>/gi;

/** The first paragraph of some HTML that reads as a sentence; the whole text when it has no paragraphs. */
export function firstParagraph(html = '') {
  const body = html.replace(NOT_PROSE, ' ');
  const paragraphs = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => plain(m[1])).filter(Boolean);
  if (!paragraphs.length) return plain(body);
  return paragraphs.find((p) => p.length >= 40) ?? paragraphs[0];
}

/** `text` cut to about `max` characters: at the end of a sentence when one fits, else at a word, with "...". */
export function clip(text, max = DESCRIPTION_LENGTH) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  const stops = [...head.matchAll(/[.!?](?=\s)/g)].map((m) => m.index + 1).filter((i) => i >= max / 2);
  if (stops.length) return head.slice(0, stops[stops.length - 1]);
  const space = head.lastIndexOf(' ');
  return `${head.slice(0, space > max / 2 ? space : max).replace(/[\s,;:–—-]+$/, '')}…`;
}

/** The description for an article's rendered HTML. */
export const describeHtml = (html) => clip(firstParagraph(html));

/**
 * The description for a landing page: the first lead, or the first block of text, or the first heading, of its
 * sections (as the build reads them: each has `kind` and its fields).
 */
export function describeSections(sections = []) {
  const first = (pick) => sections.map(pick).find((v) => typeof v === 'string' && plain(v));
  const text = first((s) => s.lead) ?? first((s) => s.html) ?? first((s) => s.heading);
  return text ? clip(firstParagraph(/<p\b/i.test(text) ? text : `<p>${text}</p>`)) : '';
}
