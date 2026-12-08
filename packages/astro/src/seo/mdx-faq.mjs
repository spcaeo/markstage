// The FAQPage of an MDX entry whose collection names the components that hold FAQ items (`faq` in markstage.config,
// docs/HEAD-KIT.md "An FAQ in MDX"). The items are read from the entry's MDX at build time, so a page does not pass them
// to <Head> a second time.
import fs from 'node:fs';
import path from 'node:path';
import { splitFrontmatter } from '@markstage/core';
import { faqFromMdx } from '@markstage/core/mdx-faq';
import { faqNode } from './jsonld.mjs';

/** The MDX of an entry, without its front matter: the content entry's own `body`, else the file in the collection's folder. */
export function mdxBodyOf(c, entry) {
  if (typeof entry?.body === 'string') return splitFrontmatter(entry.body).body;
  if (!c?.absDir || typeof entry?.id !== 'string') return '';
  const file = path.resolve(c.absDir, `${entry.id}${c.ext}`);
  if (!file.startsWith(c.absDir + path.sep)) return '';
  try {
    return splitFrontmatter(fs.readFileSync(file, 'utf8')).body;
  } catch {
    return '';
  }
}

/**
 * The FAQPage node of an entry: one node for all its FAQ components, or null when the collection names none, the page
 * holds none or none has a readable item. A body the MDX reader cannot read gives null (the site's own build reports it).
 */
export function mdxFaqNode(c, entry, { url, offKey } = {}) {
  if (!c?.faq?.length || !entry) return null;
  let found;
  try {
    found = faqFromMdx(mdxBodyOf(c, entry), c.faq, offKey === undefined ? {} : { offKey });
  } catch {
    return null;
  }
  return faqNode(found.items, { url });
}
