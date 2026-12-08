// The list section's items read from the site's files (docs/SECTIONS.md): every entry of every collection that has a page,
// as the list item of lists.mjs. The build (@markstage/astro/lists) and the editor's dropdowns (the dev server and the
// Markstage server) both read them here, so the choices are the content's real ones. Node only.
import fs from 'node:fs';
import path from 'node:path';
import { readFrontmatter } from './frontmatter.mjs';
import { entryAuthors } from './authors.mjs';
import { pageTypeOf } from './page-types.mjs';
import { groupOf, urlOf } from './site-config.mjs';
import { choicesOf, itemOf } from './lists.mjs';

const ID = /^[a-z0-9][a-z0-9-]{0,99}$/;

/**
 * An entry is live (it is built and may be listed): not a draft, not protected, and not scheduled for later. The build
 * time is MARKSTAGE_BUILD_TIME when the server builds, else now; the Markstage preview (MARKSTAGE_PREVIEW=1) shows
 * every entry. The same rule as the head kit's.
 */
export function isLiveEntry(data, { env = process.env, now = Date.parse(env.MARKSTAGE_BUILD_TIME ?? '') || Date.now() } = {}) {
  if (env.MARKSTAGE_PREVIEW === '1') return true;
  if (data?.draft === true || data?.protected === true) return false;
  const at = data?.publishAt ? Date.parse(data.publishAt instanceof Date ? data.publishAt.toISOString() : String(data.publishAt)) : NaN;
  return !(Number.isFinite(at) && at > now);
}

function readData(c, file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return c.format === 'md' ? readFrontmatter(raw) : JSON.parse(raw);
  } catch {
    return null;
  }
}

const cache = new WeakMap();

/**
 * Every entry with a page, as list items, with its `live` flag kept beside it (selectItems' `live` reads it). Read again
 * when a file changes (its size or time), so a new post is in the next list. `cfg`: the normalized site config.
 */
export function listItemsFromFiles(cfg) {
  const files = [];
  let signature = '';
  for (const c of cfg.collections ?? []) {
    if (!c.url || !c.absDir || !fs.existsSync(c.absDir)) continue;
    for (const name of fs.readdirSync(c.absDir).sort()) {
      if (!name.endsWith(c.ext) || !ID.test(name.slice(0, -c.ext.length))) continue;
      const file = path.join(c.absDir, name);
      const st = fs.statSync(file);
      signature += `${file}:${st.mtimeMs}:${st.size};`;
      files.push({ c, id: name.slice(0, -c.ext.length), file });
    }
  }
  const hit = cache.get(cfg);
  if (hit?.signature === signature) return hit.items;
  const acfg = cfg.authors ?? null;
  const site = {
    urlOf: (c, e) => {
      const u = urlOf(c, e);
      return u && !/^https?:\/\//i.test(u) ? u : null;
    },
    groupOf: (c, e) => groupOf(c, e),
    pageTypeOf: (cid, d) => pageTypeOf(cfg, cfg.collections.find((x) => x.id === cid), d),
    authors: (c, d) => entryAuthors(acfg, c.fields.author, d),
    robotsKey: cfg.hreflang?.robots ?? 'seo.robots',
  };
  const items = [];
  for (const { c, id, file } of files) {
    const data = readData(c, file);
    if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
    let item;
    try {
      item = itemOf(c, id, data, site);
    } catch {
      continue;
    }
    if (item) items.push(item);
  }
  cache.set(cfg, { signature, items });
  return items;
}

/** The real choices for the editor's dropdowns (lists.mjs choicesOf) from the site's files; author names from their files. */
export function listChoicesFromFiles(cfg) {
  const items = listItemsFromFiles(cfg);
  const authorNames = new Map();
  const a = cfg.authors;
  if (a?.absDir && fs.existsSync(a.absDir)) {
    for (const name of fs.readdirSync(a.absDir)) {
      const m = /^([a-z0-9][a-z0-9-]{0,99})\.(json|md|mdx)$/.exec(name);
      if (!m) continue;
      const d = readData({ format: m[2] === 'json' ? 'json' : 'md' }, path.join(a.absDir, name));
      const n = d && typeof d === 'object' ? String(a.fields?.name ?? 'name').split('.').reduce((o, k) => (o == null ? undefined : o[k]), d) : null;
      if (typeof n === 'string' && n.trim()) authorNames.set(m[1], n.trim());
    }
  }
  const collections = (cfg.collections ?? []).map((c) => ({ id: c.id, label: c.label }));
  const pageTypes = (cfg.pageTypes?.types ?? []).map((t) => ({ id: t.id, label: t.label }));
  return choicesOf(items, { collections, pageTypes, authorNames });
}
