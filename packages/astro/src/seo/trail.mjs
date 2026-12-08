// A page's breadcrumb trail from its own fields or from a rule (docs/HEAD-KIT.md "Breadcrumbs without visible crumbs"),
// for pages that show no crumbs and do not want each layout to compute them. The collection's `breadcrumbs` setting
// (core breadcrumbs.mjs) says where it comes from; <Head>'s `trail` prop, when given, is used instead of both.
//   1. the field: a list in the page's data, `[{name, path}]` or paths alone (named like the rule names them)
//   2. the rule: Home, then each parent page on the page's path that exists, then the page itself
// A parent page exists when a live entry of any collection has that address, or the setting's `names` names it.
import fs from 'node:fs';
import path from 'node:path';
import { crumbsOf } from '@markstage/core/breadcrumbs';
import { localePath, readFrontmatter } from '@markstage/core';
import { valueAt } from '@markstage/core/seo-schema';
import { urlOf } from '../config.mjs';
import { ID } from '../content.mjs';
import { isLive } from '../authors-files.mjs';
import { readEntry } from '../head/feeds.mjs';
import { pathKey } from '../head/paths.mjs';

const words = (s) => {
  const t = String(s).replace(/[-_]+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : String(s);
};
const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

const cache = new Map();

/**
 * The pages the site's entries make: Map of a page's address (pathKey, no language prefix) to its name. Only live
 * entries of collections with a `url`. Read again when a file in a collection changes (size, time), so a new title shows.
 */
export function pageNames(cfg) {
  let signature = '';
  const files = [];
  for (const c of cfg.collections) {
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
  if (hit?.signature === signature) return hit.names;
  const names = new Map();
  for (const { c, id, file } of files) {
    const data = readEntry(c, file, readFrontmatter);
    if (!data || typeof data !== 'object' || !isLive(data)) continue;
    const url = urlOf(c, { id, data });
    if (!url || /^https?:\/\//i.test(url)) continue;
    const key = pathKey(url);
    // the first entry that owns an address names it
    if (!names.has(key)) names.set(key, text(valueAt(data, c.fields.title)) || words(id));
  }
  cache.set(cfg, { signature, names });
  return names;
}

/**
 * The trail of one page, or null when the collection's setting finds none.
 *   b          the collection's `breadcrumbs` setting
 *   data       the page's fields
 *   name       the page's own name (its last crumb)
 *   path       the page's path as it is served, with its language prefix
 *   basePath   the same without the prefix; `locale` the language copy it is in, or null
 * Returns [{name, path}] with the page itself last.
 */
export function trailFor(cfg, b, { data, name, path: pagePath, basePath, locale }) {
  if (!b) return null;
  const here = (p) => (locale ? localePath(locale, p) : p);
  const nameOf = (p) => {
    const given = Object.entries(b.names).find(([k]) => pathKey(k) === pathKey(p));
    return given ? given[1] : pageNames(cfg).get(pathKey(p)) ?? '';
  };
  const self = { name, path: pagePath };
  const closed = (list) => (list.length && pathKey(list[list.length - 1].path) === pathKey(pagePath) ? list : [...list, self]);

  // 1. the page's own field
  const given = b.key ? crumbsOf(valueAt(data ?? {}, b.key)) : null;
  if (given) {
    const list = given.map((c) => ({ name: c.name || nameOf(c.path) || words(pathKey(c.path).split('/').pop() || ''), path: c.path }));
    return closed(list.filter((c) => c.name));
  }

  // 2. the rule: Home, the parents that exist, the page itself
  if (!b.path) return null;
  const segments = String(basePath).split('/').filter(Boolean);
  const list = [];
  if (b.home) list.push({ name: b.home, path: here('/') });
  for (let i = 1; i < segments.length; i++) {
    const p = `/${segments.slice(0, i).join('/')}/`;
    const found = nameOf(p);
    if (found) list.push({ name: found, path: here(p) });
  }
  return closed(list);
}
