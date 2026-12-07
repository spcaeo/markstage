// Small text helpers for the components of this area.

/** A link that leaves the site: an absolute address (it opens in a new tab). */
export const isExternal = (href: string): boolean => /^https?:\/\//.test(href);

/** Plain text from a piece of HTML: tags out, the common entities decoded, spaces folded. */
export function stripHtml(input: string): string {
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** A lower-case address-safe word list: "Why we ask" -> "why-we-ask". */
export function slugify(input: string): string {
  return stripHtml(input)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

/** Gives every heading on a page a unique id; make one per page. */
export function idMaker() {
  const seen = new Map<string, number>();
  return (text: string, preferred?: string): string => {
    const base = preferred || slugify(text) || 'section';
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}-${n + 1}`;
  };
}

/** The one number inside a figure, for data-count: "830+" -> "830", "4.9" -> "4.9". Not "1,200" or "24/7". */
export const countOf = (text: string): string | undefined => /^\D*(\d{1,6}(?:\.\d{1,2})?)\D*$/.exec(text.trim())?.[1];

/** What stands in for a name while a dictionary sentence is cut around it (a character that cannot be in a name). */
export const NAME_HERE = '\u0001';

/**
 * Cuts a dictionary sentence written with `{ name: NAME_HERE }` into the words before and after the name, so a
 * component can draw the name itself between them inside `translate="no"` (a regional copy then leaves it as written).
 */
export function aroundName(sentence: string): [string, string] {
  const [before, after = ''] = sentence.split(NAME_HERE);
  return [before ?? '', after];
}
