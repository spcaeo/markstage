// Editor-only pages (docs/SETTINGS-PAGE.md "A page only the editor needs"): pages of the site that exist for `astro dev`,
// the editor and the Markstage preview, and are left out of a production build. A settings page (`settings.page`) is the
// usual one: it shows the header, the footer and the pop-ups to be edited where they stand, and no visitor needs it.
//
//   editorOnly: ['/site-settings/', '/article-settings/', '/drafts/*']      in markstage.config: the paths, or a prefix with "/*"
//   settings: { ..., page: '/site-settings/', editorOnly: true }            the settings page counts as one
//
// Pure: no disk. The integration (astro/src/head/editor-only.mjs) takes the pages out of the build with `matcher`.

const PATH = /^\/(?:[^\s\\?#*]+\/?)?\*?$/;

const normal = (p) => {
  let s = String(p ?? '/').split(/[?#]/)[0];
  try {
    s = decodeURIComponent(s);
  } catch {
    // not valid percent-encoding: compared as written
  }
  s = s.replace(/\/index\.html$/i, '/').replace(/\.html$/i, '').replace(/\/+$/, '');
  return s || '/';
};

/**
 * The editor-only paths checked, as one list of site paths: `raw` (the config's `editorOnly`) plus the settings page when
 * `rawSettings.editorOnly` is true. `fail(message)` throws the config's own error. Empty when the site has none.
 */
export function editorOnlyOf(raw, { settings = null, rawSettings = null, fail }) {
  const list = [];
  if (raw !== undefined && raw !== null) {
    if (!Array.isArray(raw)) fail('editorOnly must be a list of paths, such as ["/site-settings/"].');
    raw.forEach((p, i) => {
      const ok = typeof p === 'string' && PATH.test(p) && !p.startsWith('//') && !/(^|\/)\.\.(\/|$)/.test(p) && (!p.includes('*') || p.endsWith('/*'));
      if (!ok) fail(`editorOnly[${i}] must be a path of the site, such as "/site-settings/" (a prefix may end in "/*"): ${JSON.stringify(p)}.`);
      if (normal(p.endsWith('/*') ? p.slice(0, -2) : p) === '/') fail('editorOnly: the home page cannot be editor-only (and "/*" would be every page).');
      list.push(p);
    });
  }
  const flag = rawSettings?.editorOnly;
  if (flag !== undefined && typeof flag !== 'boolean') fail('settings.editorOnly must be true or false.');
  if (flag === true) {
    if (!settings) fail('settings.editorOnly: the site has no settings page.');
    if (normal(settings.page) === '/') fail('settings.editorOnly: the settings page is the home page ("/"), which every visitor needs. Give `settings.page` its own path, such as "/site-settings/".');
    list.push(settings.page);
  }
  return [...new Set(list)];
}

/** The paths as a test on a built page's path: true for an exact page (any way of writing it), or under a "/*" prefix. */
export function editorOnlyMatcher(paths) {
  const exact = new Set();
  const prefixes = [];
  for (const p of paths ?? []) {
    if (p.endsWith('/*')) prefixes.push(normal(p.slice(0, -2)));
    else exact.add(normal(p));
  }
  return (pagePath) => {
    const key = normal(pagePath);
    return exact.has(key) || prefixes.some((x) => key === x || key.startsWith(`${x}/`));
  };
}
