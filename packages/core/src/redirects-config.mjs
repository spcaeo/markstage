// `redirects` in markstage.config (docs/REDIRECTS.md): `true` or `{file, pages, nginx, locales}` turns on the built-in store; a
// site that names its own hook (`{command: [...]}`, docs/API.md "The redirects hook") keeps it and has no store.
import path from 'node:path';

export const REDIRECTS_FILE = 'src/site/redirects.json';
const KEYS = ['file', 'pages', 'nginx', 'locales', 'timeoutSeconds'];

/**
 * The built-in store's settings: {file, absFile, pages, nginx, locales}, or null when `redirects` is not the built-in kind.
 *   file     the store, inside the project (default src/site/redirects.json)
 *   pages    write a small redirect page at each old path, for a static host that reads no redirect file (default true)
 *   nginx    write redirects.nginx, the maps a site served by nginx includes (default false)
 *   locales  codes of the copies (as in `locales`) whose pages are the root's pages again under a prefix: a redirect of the
 *            root copy is written for each of them too (default none)
 */
export function redirectStoreOf(raw, root, fail) {
  if (raw === undefined || raw === null || raw === false) return null;
  if (raw === true) raw = {};
  if (typeof raw !== 'object' || Array.isArray(raw) || raw.command !== undefined) return null;
  for (const k of Object.keys(raw)) if (!KEYS.includes(k)) fail(`redirects.${k} is not a setting (${KEYS.join(', ')}); a site's own hook is {command: [...]}.`);
  const file = raw.file ?? REDIRECTS_FILE;
  if (typeof file !== 'string' || path.isAbsolute(file) || file.split(/[\\/]/).includes('..') || !file.endsWith('.json')) fail('redirects.file must be a .json path inside the site, such as src/site/redirects.json.');
  for (const k of ['pages', 'nginx']) if (raw[k] !== undefined && typeof raw[k] !== 'boolean') fail(`redirects.${k} must be true or false.`);
  if (raw.locales !== undefined && !(Array.isArray(raw.locales) && raw.locales.every((c) => typeof c === 'string' && c))) fail('redirects.locales must be a list of locale codes, such as ["en-GB"].');
  const absFile = path.resolve(root, file);
  if (!absFile.startsWith(root + path.sep)) fail('redirects.file must be inside the project.');
  return { file, absFile, pages: raw.pages !== false, nginx: raw.nginx === true, locales: raw.locales ?? [] };
}
