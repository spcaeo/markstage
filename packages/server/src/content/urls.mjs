// URL-scheme rule for every role: a link, image or box URL must be http(s), mailto, tel or relative. Checked
// generically on the saved document (every attr named href, src or url, link marks included, at any depth), on
// frontmatter and on JSON entries, so `javascript:`, `data:`, `vbscript:` and friends never reach the site. Markdown
// is also read the way the site's renderer reads it (converter `markdownUrls`, a CommonMark parse): an autolink such
// as `<javascript:x>` is text in the editor's document but a live link on the site (security review 3 Nov, S1).

import { isSafeUrl, schemeOf } from '@markstage/core/link-map';

// the scheme rule itself is core's (link-map.mjs), shared with the Authors screen's photo check (core authors.mjs)
export { isSafeUrl, schemeOf };
const URL_KEY = /^(href|src|url)$/i;

/** The unsafe ones of a list of URLs (as `markdownUrls` gives them), shortened for a message. */
export const unsafeOf = (urls) => urls.filter((u) => typeof u === 'string' && !isSafeUrl(u)).map((u) => u.slice(0, 200));

/** Every unsafe URL value under `node` (documents, frontmatter, JSON data). */
export function unsafeUrls(node, out = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 200) return out;
  if (Array.isArray(node)) {
    for (const item of node) unsafeUrls(item, out, depth + 1);
    return out;
  }
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === 'string' && URL_KEY.test(key) && !isSafeUrl(value)) out.push(value.slice(0, 200));
    else if (value && typeof value === 'object') unsafeUrls(value, out, depth + 1);
  }
  return out;
}
