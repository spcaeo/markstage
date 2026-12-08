// A page's breadcrumb trail for structured data (docs/HEAD-KIT.md "Breadcrumbs without visible crumbs"). A collection's
// `breadcrumbs` says where the trail comes from when the page does not pass one to <Head>:
//
//   breadcrumbs: true                                    the page's own field (key "breadcrumbs"), else the rule below
//   breadcrumbs: { key: 'trail',                          the field's key (false: no field)
//                  path: true,                            the rule: Home, each parent page on the path, the page itself
//                  home: 'Home',                          the first crumb's name (false: no Home crumb)
//                  names: { '/blog/': 'Blog' } }          pages no entry owns (a list page), named by their path
//
// Which source wins, first one found: the `trail` prop of <Head>, then the page's field, then the rule. Pure: no disk.

const KEY = /^[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*)*$/;
const SETTINGS = new Set(['key', 'path', 'home', 'names']);

const sitePath = (p) => typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && !/[\s\\]/.test(p);

/** A collection's `breadcrumbs` checked: {key, path, home, names}, or null when it has none. */
export function breadcrumbsConfigOf(c, fail) {
  const raw = c.breadcrumbs;
  if (raw === undefined || raw === null || raw === false) return null;
  const where = `collection "${c.id}" breadcrumbs`;
  const o = raw === true ? {} : raw;
  if (!o || typeof o !== 'object' || Array.isArray(o)) fail(`${where}: must be true or an object such as { key: 'breadcrumbs', path: true, home: 'Home', names: { '/blog/': 'Blog' } }.`);
  for (const k of Object.keys(o)) if (!SETTINGS.has(k)) fail(`${where}: "${k}" is not a setting of breadcrumbs (key, path, home, names).`);
  const key = o.key === undefined ? 'breadcrumbs' : o.key;
  if (key !== false && (typeof key !== 'string' || !KEY.test(key))) fail(`${where}: key must be the field that holds the trail, such as "breadcrumbs", or false for none: ${JSON.stringify(o.key)}.`);
  if (o.path !== undefined && typeof o.path !== 'boolean') fail(`${where}: path must be true or false.`);
  const home = o.home === undefined ? 'Home' : o.home;
  if (home !== false && (typeof home !== 'string' || !home.trim() || home.length > 80)) fail(`${where}: home must be the name of the first crumb, such as "Home", or false for none.`);
  const names = {};
  if (o.names !== undefined) {
    if (!o.names || typeof o.names !== 'object' || Array.isArray(o.names)) fail(`${where}: names must be an object of site paths and names, such as { '/blog/': 'Blog' }.`);
    for (const [p, n] of Object.entries(o.names)) {
      if (!sitePath(p)) fail(`${where}: names.${p} must be a path of the site that starts with "/": "/blog/".`);
      if (typeof n !== 'string' || !n.trim()) fail(`${where}: names["${p}"] must be a name.`);
      names[p] = n.trim();
    }
  }
  const out = { key: key === false ? null : key, path: o.path ?? true, home: home === false ? null : home.trim(), names };
  if (!out.key && !out.path) fail(`${where}: with no field and no path rule there is nothing to build a trail from.`);
  return out;
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * The crumbs a field holds: a list of `{name, path}` (a crumb may also say `title` or `label` for its name, and `url`
 * or `href` for its path) or of paths alone (their names are found by the caller, `name: ''`). A path is a path of the
 * site or a full web address. What is not a crumb is left out. Returns null when `value` is not a list or holds none.
 */
export function crumbsOf(value) {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const item of value) {
    const crumb = typeof item === 'string' ? { name: '', path: str(item) } : item && typeof item === 'object' ? { name: str(item.name) || str(item.title) || str(item.label), path: str(item.path) || str(item.url) || str(item.href) } : null;
    if (crumb && (sitePath(crumb.path) || /^https?:\/\/\S+$/i.test(crumb.path))) out.push(crumb);
  }
  return out.length ? out : null;
}
