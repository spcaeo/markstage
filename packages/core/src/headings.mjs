// The ids a site's headings get, as Astro gives them: github-slugger, one slugger for a whole page, headings taken in the
// order they stand, a repeat getting -1, -2... (Astro's own heading ids plugin, @astrojs/markdown-remark and
// markdown-satteri, uses the same package). A table of contents, an anchor link or an importer's `slug` prop that is
// built with these matches the id on the page. Pure.
import GithubSlugger, { slug } from 'github-slugger';
import { mdxParser } from './markdown/mdx.mjs';

/** The id a heading's text gives, with no regard for the others on the page: "Why we ask?" -> "why-we-ask". */
export const headingSlug = (text) => slug(String(text ?? ''));

/** A slugger for one page: each call gives the next heading's id, a repeat getting -1, -2... as on the page. */
export function createSlugger() {
  const g = new GithubSlugger();
  return (text) => g.slug(String(text ?? ''));
}

/** The words of a Markdown node, as the page's text of it: text and code, links and emphasis through. */
function wordsOf(n) {
  if (n.type === 'text' || n.type === 'inlineCode') return n.value;
  if (n.type === 'break') return ' ';
  return (n.children ?? []).map(wordsOf).join('');
}

/**
 * The headings of a Markdown or MDX text, in order: [{depth, text, id}], each id as the page would give it. Headings
 * inside a component's children and inside quotes and lists count too. Returns null when the text cannot be read as MDX.
 */
export function headingsOf(markdown) {
  let tree;
  try {
    tree = mdxParser.parse(String(markdown));
  } catch {
    return null;
  }
  const next = createSlugger();
  const out = [];
  const walk = (n) => {
    if (n.type === 'heading') {
      const text = wordsOf(n).replace(/\s+/g, ' ').trim();
      out.push({ depth: n.depth, text, id: next(text) });
      return;
    }
    for (const c of n.children ?? []) walk(c);
  };
  try {
    walk(tree);
  } catch {
    return null; // nested too deep to walk
  }
  return out;
}
