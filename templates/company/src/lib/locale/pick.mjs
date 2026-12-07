// Which copy of the site suits a visitor, from the languages their browser lists. Used by the region banner in the
// browser and by tests in Node, so it is plain JavaScript with no page framework. It only suggests: nothing here
// moves anyone.

/**
 * The copy the visitor's first matching language names, or null when they are already on it or no language matches.
 *  - 'en-GB' matches the copy coded en-GB exactly (letter case ignored);
 *  - 'fr-CA' or a bare 'fr' matches the one copy in French when no copy is coded fr-CA;
 *  - a language that several copies share (a bare 'en' beside en-US and en-GB) picks none of them.
 * The first language in the list that the site has decides; later ones are not looked at.
 * @param {readonly string[]} languages the browser's languages, most wanted first
 * @param {readonly string[]} codes every copy's code, the current one included
 * @param {string} current the code of the copy being read
 * @returns {string | null} the code of the copy to suggest
 */
export function pickRegion(languages, codes, current) {
  const lower = codes.map((c) => c.toLowerCase());
  for (const tag of languages) {
    const t = String(tag).toLowerCase();
    const exact = lower.indexOf(t);
    const lang = t.split('-')[0];
    const sameLanguage = lower.map((c, i) => (c.split('-')[0] === lang ? i : -1)).filter((i) => i >= 0);
    if (exact < 0 && sameLanguage.length === 0) continue; // this language is not on the site: look at the next one
    // a language several copies share (en-AU beside en-US and en-GB, or a bare en) names none of them: stay as we are
    if (exact < 0 && sameLanguage.length > 1) return null;
    const hit = exact >= 0 ? exact : sameLanguage[0];
    return codes[hit] === current ? null : codes[hit];
  }
  return null;
}
