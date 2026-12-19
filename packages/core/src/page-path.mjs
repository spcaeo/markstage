// May a page be asked for at this address, inside the server, to be drawn with unsaved changes (docs/API-PREVIEW.md)?
// An entry's address comes from its own file, so whoever may edit the entry wrote it; a dev server has addresses that
// are no page (/__open-in-editor starts a program, /@fs/ reads files). Only a plain page path passes: one slash at the
// start and between its parts, no query, no fragment, no part that starts with "@", "__" or ".", read as written and
// as decoded, however many times over. Used by both ends: the server and the site's dev server.

const MAX = 2000;
/** control characters, a backslash, a query, a fragment */
const ODD = /[\0-\x1f\x7f\\?#]/;
/** an empty part ("//"), or one that starts as the dev server's own or a hidden file does */
const PART = /\/(?:\/|@|__|\.)/;

export function isPagePath(p) {
  if (typeof p !== 'string' || p[0] !== '/' || p.length > MAX) return false;
  for (let first = true; ; first = false) {
    if (ODD.test(p) || PART.test(p)) return false;
    let next;
    try {
      next = decodeURIComponent(p);
    } catch {
      // "%" that is no code: a bad address as it is written, a plain "%" once decoded
      return !first;
    }
    if (next === p) return true;
    p = next;
  }
}
