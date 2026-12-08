// Plain text from HTML: the one place that turns an HTML field into the text a machine reads (docs/HEAD-KIT.md "Text in
// structured data"). Used for every piece of JSON-LD text that comes from an HTML field: the questions and answers of an
// FAQ, a video's title and description, a page's description and headline. Tags become spaces, HTML entities become the
// characters they stand for (named: &amp; &nbsp; &rsquo;, numeric: &#160; &#x2019;), every kind of space (a no-break
// space, a thin space) becomes a normal one, and runs of white space become one. Pure: no Node imports.

// the Latin-1 letters and signs, U+00A0 to U+00FF, by their HTML names in order
const LATIN1 = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(' ');

export const NAMED = Object.freeze({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  ...Object.fromEntries(LATIN1.map((name, i) => [name, String.fromCharCode(0xa0 + i)])),
  ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwnj: '\u200c', zwj: '\u200d', lrm: '\u200e', rlm: '\u200f',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', dagger: '†', Dagger: '‡',
  bull: '•', hellip: '…', permil: '‰', prime: '′', Prime: '″', lsaquo: '‹', rsaquo: '›', euro: '€', trade: '™',
  larr: '←', uarr: '↑', rarr: '→', darr: '↓', harr: '↔', minus: '−', infin: '∞', ne: '≠', le: '≤', ge: '≥',
});

/** HTML entities in `s` as the characters they stand for; one not known (or out of range) is left as it is. */
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isInteger(n) && n > 0 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : m;
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
  });
}

/** The text of an HTML string: tags to spaces, entities decoded, every space a plain one, white space collapsed and trimmed. */
export function htmlText(html) {
  if (html === undefined || html === null) return '';
  return decodeEntities(
    String(html)
      // what is never text: comments, scripts and styles with their content
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      // a tag (not a "<" in a sentence such as "2 < 3")
      .replace(/<\/?[A-Za-z][^>]*>/g, ' '),
  )
    // soft hyphens and zero-width characters vanish; no-break, thin and other spaces become a plain space
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/[\s\p{Zs}]+/gu, ' ')
    .trim();
}
