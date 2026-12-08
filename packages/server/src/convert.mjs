// @markstage/server/convert: the importer's HTML converter for a site's own scripts (docs/IMPORT.md "The converter on
// its own"). The same reader, converter rules, link rules and picture handling as the server's import, with no server:
//
//   import { convertHtml, pictureStore } from '@markstage/server/convert';
//   const media = pictureStore({ dir: 'src/assets/media', publicPath: '/media', base: 'https://old.example.com', keepPaths: true });
//   const { markdown, notes, pictures } = await convertHtml(html, { base: 'https://old.example.com', mdx: true, rules, media,
//     redirects: fs.readFileSync('src/site/redirects.json', 'utf8') });
//
// `rules`: a rules file's JSON (text or object), checked here. `media`: a pictureStore (shared by the texts of one run,
// so a picture is fetched once), or its options; without it pictures keep their addresses (and get their size from the
// old <img>). `moved(path)` or `redirects` (the redirects store's text or list) give the new path of an old address, for
// the link rules' `rewrite`.
import { keyOf, parseStore } from '@markstage/core/redirects';
import { htmlToMarkdown } from './import/convert/html.mjs';
import { checkRules } from './import/convert/rules.mjs';
import { attrSize, pictureStore } from './import/convert/pictures.mjs';
import { parseHtml, safeUrl } from './library/html.mjs';

export { checkRules, pictureStore };

/** The address an <img> really shows (a lazy-loading plugin keeps it in data-src), as the converter reads it. */
function realSrc(attrs) {
  const src = attrs.src ?? '';
  const lazy = attrs['data-src'] || attrs['data-lazy-src'] || attrs['data-original'] || attrs['data-orig-file'];
  if (lazy && (!src || src.startsWith('data:') || /placeholder|blank\.gif|lazy/i.test(src))) return lazy;
  return src;
}

/** Every picture address of a text, made absolute (one walk of the tree). */
function pictureUrls(html, base) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children ?? []) {
      if (!c.tag) continue;
      if (c.tag === 'img') {
        const u = safeUrl(realSrc(c.attrs ?? {}), base);
        if (u && /^https?:/.test(u)) out.push(u);
      }
      walk(c);
    }
  };
  walk(parseHtml(String(html ?? '')));
  return out;
}

/** `moved(path)` from the redirects store's text or list: the new path of an old one (paths only), else null. */
export function movedFrom(redirects) {
  const list = typeof redirects === 'string' ? parseStore(redirects).redirects : Array.isArray(redirects) ? redirects : (redirects?.redirects ?? []);
  const map = new Map();
  for (const r of list) {
    const k = keyOf(r?.from);
    if (k && typeof r.to === 'string' && r.to.startsWith('/') && !r.to.startsWith('//')) map.set(k, r.to);
  }
  return (p) => map.get(keyOf(p)) ?? null;
}

/**
 * HTML as Markdown, MDX or a JSON page's sections: {markdown, notes, components, sections?, pictures}. `pictures` lists
 * what was done with each picture brought in ([{url, src, width, height, reused, file}] or [{url, problem}]).
 */
export async function convertHtml(html, { base, mdx = false, rules = null, sections = null, media = null, moved = null, redirects = null, markdown = [] } = {}) {
  const compiled = rules ? checkRules(rules) : null;
  const notes = [];
  const store = media ? (typeof media.prepare === 'function' ? media : pictureStore({ base, ...media })) : null;
  if (store) await store.prepare(pictureUrls(html, base), (text) => notes.push({ kind: 'image', text }));
  const mover = typeof moved === 'function' ? moved : moved && typeof moved === 'object' ? (p) => moved[p] ?? moved[keyOf(p)] ?? null : redirects ? movedFrom(redirects) : null;
  const out = htmlToMarkdown(html, {
    base,
    mdx,
    rules: compiled,
    // a JSON page's sections: `sections: true` takes the rules file's own (`sections.rest`), or give {rest}
    sections: sections === true ? (compiled?.sections ?? {}) : sections,
    markdown,
    moved: mover,
    image: store ? (u) => store.src(u) : (u) => u,
    size: store ? (u, img) => store.size(u, img) : (_u, img) => attrSize(img),
  });
  return { ...out, notes: [...notes, ...out.notes], pictures: store ? store.list() : [] };
}
