// The last pass over a copy's page: respell its words and move its internal links under the copy's prefix. Plain
// JavaScript with no page framework, so the build and the tests can call it on any piece of HTML.
import { SITE } from '../../site/site.mjs';

/** Elements whose text is never respelled: code, scripts, styles, form values, vector drawings. */
const VERBATIM = new Set(['script', 'style', 'code', 'pre', 'kbd', 'samp', 'textarea', 'svg', 'math']);
/** Elements whose content is raw text, not markup: it is copied over untouched up to their closing tag. */
const RAW = new Set(['script', 'style', 'textarea']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const TOKEN = /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/g;
/** Attributes a reader or a screen reader says aloud. */
const SPOKEN = /(\s(?:alt|title|aria-label|placeholder)=)("([^"]*)"|'([^']*)')/gi;
/** Marks a part the author wants left alone. */
const LEAVE_ALONE = /\s(?:translate="no"|data-no-respell)(?=[\s>/=])/;

/**
 * Applies `respell` to every text node, and to the spoken attributes of every tag, outside elements that are code,
 * marked translate="no" or marked data-no-respell (such a tag keeps its own alt, title and aria-label as written too). Everything else is copied as it was.
 */
export function respellHtml(html, respell) {
  let out = '';
  let pos = 0;
  let skip;
  let lower;
  const re = new RegExp(TOKEN.source, 'g');
  let m;
  while ((m = re.exec(html))) {
    const text = html.slice(pos, m.index);
    out += skip ? text : respell(text);
    pos = m.index + m[0].length;
    const name = m[1]?.toLowerCase();
    if (!name) {
      out += m[0]; // a comment
      continue;
    }
    const closing = m[0].startsWith('</');
    const selfClosing = VOID.has(name) || m[0].endsWith('/>');
    out += skip || closing || LEAVE_ALONE.test(m[0]) ? m[0] : m[0].replace(SPOKEN, (_all, pre, quoted, d, s) => `${pre}${quoted[0]}${respell(d ?? s)}${quoted[0]}`);
    if (skip) {
      if (name === skip.name && !selfClosing) skip.depth += closing ? -1 : 1;
      if (skip.depth === 0) skip = undefined;
    } else if (!closing && !selfClosing && (VERBATIM.has(name) || LEAVE_ALONE.test(m[0]))) {
      skip = { name, depth: 1 };
    }
    // the inside of a script or a style is not markup: jump to its end tag so a "<" in code is not read as a tag
    if (!closing && !selfClosing && RAW.has(name)) {
      lower ??= html.toLowerCase();
      const end = lower.indexOf(`</${name}`, pos);
      const stop = end < 0 ? html.length : end;
      out += html.slice(pos, stop);
      pos = stop;
      re.lastIndex = stop;
    }
  }
  const rest = html.slice(pos);
  return out + (skip ? rest : respell(rest));
}

/** Parts of a site that are not pages, so a link to them is never moved. */
const NOT_PAGES = ['/_astro/', '/_image', '/okf/', '/markstage/', '/fonts/', '/api/'];
const hasFileName = (path) => /\.[a-z0-9]{1,8}$/i.test(path.split('/').pop() ?? '');

/**
 * Where a link written for the default copy goes in `copy`. `i18n` is a set from makeI18n. Returns the href as it
 * should be written: anything that is not a plain internal page link comes back as it was.
 *  - a copy with every page: the same path under its prefix ('/blog/?x=1#a' -> '/en-gb/blog/?x=1#a');
 *  - a translated copy: that page's translation when a group names one, else the link is left pointing at the original;
 *  - links already inside a copy, files, assets, other sites, mail, phone and same-page links: untouched.
 */
export function localizeHref(href, copy, i18n) {
  if (!href || copy.default) return href;
  let origin = '';
  let rest = href;
  if (/^https?:\/\//i.test(href)) {
    const site = new URL(SITE).origin;
    if (!href.toLowerCase().startsWith(`${site.toLowerCase()}/`)) return href;
    origin = href.slice(0, site.length);
    rest = href.slice(site.length);
  }
  if (!rest.startsWith('/') || rest.startsWith('//')) return href;
  const cut = rest.search(/[?#]/);
  const pathPart = cut < 0 ? rest : rest.slice(0, cut);
  const tail = cut < 0 ? '' : rest.slice(cut);
  if (NOT_PAGES.some((p) => pathPart.startsWith(p)) || hasFileName(pathPart)) return href;
  if (i18n.localeOf(pathPart) !== i18n.DEFAULT_LOCALE) return href;
  const target = copy.everyPage ? `${copy.prefix}${pathPart}` : i18n.pathIn(pathPart, copy.code);
  return target ? `${origin}${target}${tail}` : href;
}

/** Moves every link and form address in `html` for `copy`; links marked data-region-link are left alone. */
export function localizeLinks(html, copy, i18n) {
  if (copy.default) return html;
  return html.replace(/<(?:a|form|area)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) => {
    if (/\sdata-region-link(?=[\s>/=])/.test(tag)) return tag;
    return tag.replace(/(\s(?:href|action)=)(?:"([^"]*)"|'([^']*)')/gi, (_all, pre, d, s) => {
      const q = d !== undefined ? '"' : "'";
      return `${pre}${q}${localizeHref(d ?? s, copy, i18n)}${q}`;
    });
  });
}

/** The whole pass for one copy: respell (when it has a spelling) then move the links. The default copy is returned as it is. */
export function finishHtml(html, copy, i18n, respell) {
  if (copy.default) return html;
  const spelled = respell ? respellHtml(html, respell) : html;
  return localizeLinks(spelled, copy, i18n);
}
