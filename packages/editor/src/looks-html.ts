// Does a stored text look like HTML (a tag or a character reference)? Used to tell a rich value from a plain one, in the
// page agent and the schema guesser. Linear in the text: `/<\/?[a-z][^>]*>/` starts over at every "<a" of "<a<a<a…" and
// scans to the end each time (quadratic); a tag is "<", an optional "/", a letter, and some ">" after it, so it is
// enough to find the first "<letter" and ask whether a ">" comes later.

const TAG_START = /<\/?[a-z]/i;
// (a reference's letters never hold "&", so each "&" scans its own run once: linear)
const REFERENCE = /&[a-z#0-9]+;/i;

/** True when `s` has a tag (`<p>`, `</b>`, `<a href…>`) or a character reference (`&amp;`, `&#8217;`). */
export function looksLikeHtml(s: string): boolean {
  const start = TAG_START.exec(s);
  if (start && s.indexOf('>', start.index + 2) !== -1) return true;
  return REFERENCE.test(s);
}
