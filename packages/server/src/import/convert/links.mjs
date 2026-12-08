// Link rules of a converter rules file (docs/IMPORT.md "Link rules"): what happens to each <a> of the old text. A link
// is internal when its origin is one of the site's (`origins`, else the origin of the address the text came from), and
// external otherwise; mailto: and tel: links are neither and are left as they are. For each kind a rule can:
//   tracking  "strip" takes tracking query parameters off (utm_*, gclid, fbclid, … and `trackingParams`), "keep" leaves them
//   target    "_blank" / "_self" sets it, false drops it, "keep" keeps the old link's own (if it is one of those two)
//   rel       words such as "noopener noreferrer" set it, false drops it, "keep" keeps the old link's own known words
//   rewrite   (internal) an old address the site has moved is written as its new path (the redirects or the importer's
//             moved-address map, given by the caller as `moved(path)`)
//   path      (internal) the link is written as a path of the site ("/about/") instead of a full address; true unless false
// A Markdown link has no place for target and rel: they are written where a link carries them (a link prop, as
// {href, text, target, rel}, and the HTML of an `html` source or an HTML section). Pure, and linear in the address.

export const TRACKING = Object.freeze(['gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'yclid', 'twclid', 'ttclid', 'li_fat_id', 'igshid', 'mc_cid', 'mc_eid', '_ga', '_gl', '_hsenc', '_hsmi', '__hstc', '__hssc', '__hsfp', 'mkt_tok', 'oly_anon_id', 'oly_enc_id', 'vero_id', 'wickedid', 'srsltid']);
export const REL_WORDS = Object.freeze(['noopener', 'noreferrer', 'nofollow', 'sponsored', 'ugc', 'external', 'me', 'author', 'help', 'license', 'prev', 'next', 'tag']);
const TARGETS = ['_blank', '_self'];
const PARAM = /^[A-Za-z0-9_.-]{1,64}$/;
const KIND_KEYS = { internal: ['tracking', 'target', 'rel', 'rewrite', 'path'], external: ['tracking', 'target', 'rel'] };
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** The origin of an address ("https://www.example.com"), or null. */
function originOf(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'http:' || x.protocol === 'https:' ? x.origin : null;
  } catch {
    return null;
  }
}

const relWords = (s) => [...new Set(String(s).toLowerCase().split(/\s+/).filter(Boolean))];

/** The `links` part of a rules file, checked: {origins, internal, external, params}. `fail(where, words)` throws. */
export function checkLinks(raw, fail, where = 'rules.links') {
  if (!isObj(raw)) fail(where, '{origins?, internal?: {tracking, target, rel, rewrite, path}, external?: {tracking, target, rel}, trackingParams?}.');
  const bad = Object.keys(raw).find((k) => !['origins', 'internal', 'external', 'trackingParams'].includes(k));
  if (bad) fail(`${where}.${bad}`, `“${bad}” is not part of the link rules (origins, internal, external, trackingParams).`);
  const origins = raw.origins === undefined ? [] : raw.origins;
  if (!Array.isArray(origins) || origins.length > 20) fail(`${where}.origins`, 'a list (at most 20) of the site’s addresses, such as "https://www.example.com".');
  const outOrigins = origins.map((o, i) => {
    const got = typeof o === 'string' && o.length <= 200 ? originOf(o) : null;
    if (!got) fail(`${where}.origins[${i}]`, 'an http(s) address such as "https://www.example.com".');
    return got;
  });
  const params = raw.trackingParams === undefined ? [] : raw.trackingParams;
  if (!Array.isArray(params) || params.length > 50 || params.some((p) => typeof p !== 'string' || !PARAM.test(p))) fail(`${where}.trackingParams`, 'a list (at most 50) of query parameter names, such as "ref".');
  const kind = (k) => {
    const v = raw[k] ?? {};
    const at = `${where}.${k}`;
    if (!isObj(v)) fail(at, `{${KIND_KEYS[k].join(', ')}}.`);
    const unknown = Object.keys(v).find((x) => !KIND_KEYS[k].includes(x));
    if (unknown) fail(`${at}.${unknown}`, `“${unknown}” is not part of a rule for ${k} links (${KIND_KEYS[k].join(', ')}).`);
    if (v.tracking !== undefined && !['strip', 'keep'].includes(v.tracking)) fail(`${at}.tracking`, '"strip" or "keep".');
    if (v.target !== undefined && v.target !== false && v.target !== 'keep' && !TARGETS.includes(v.target)) fail(`${at}.target`, '"_blank", "_self", "keep" or false (no target).');
    if (v.rel !== undefined && v.rel !== false && v.rel !== 'keep') {
      if (typeof v.rel !== 'string' || v.rel.length > 100 || !relWords(v.rel).length) fail(`${at}.rel`, 'words such as "noopener noreferrer", "keep" or false (no rel).');
      const unknownRel = relWords(v.rel).find((w) => !REL_WORDS.includes(w));
      if (unknownRel) fail(`${at}.rel`, `“${unknownRel}” is not a rel word this file takes (${REL_WORDS.join(', ')}).`);
    }
    for (const b of ['rewrite', 'path']) if (v[b] !== undefined && typeof v[b] !== 'boolean') fail(`${at}.${b}`, 'true or false.');
    return {
      tracking: v.tracking ?? 'keep',
      target: v.target ?? null,
      rel: v.rel === undefined ? null : v.rel === false || v.rel === 'keep' ? v.rel : relWords(v.rel).join(' '),
      ...(k === 'internal' ? { rewrite: v.rewrite !== false, path: v.path !== false } : {}),
    };
  };
  return { origins: outOrigins, internal: kind('internal'), external: kind('external'), params };
}

/**
 * The link rules ready for one text: {kindOf(url), href(url), finish(url), attrs(url, oldAttrs)}. `base`: the address the
 * text came from (its origin is the site's when the rules name none); `moved(path)`: the new path of an old one, or null.
 * `href` takes an absolute address (as the converter has made it) and gives it back absolute, tracking taken off and
 * moved; the caller's own link mapping runs next (the importer's), then `finish` writes an internal one as a path.
 */
export function linkRules(compiled, { base = null, moved = null } = {}) {
  const origins = new Set(compiled.origins.length ? compiled.origins : [originOf(base)].filter(Boolean));
  const tracking = new Set([...TRACKING, ...compiled.params].map((p) => p.toLowerCase()));
  const kindOf = (url) => {
    const o = originOf(url);
    if (!o) return null;
    return origins.has(o) ? 'internal' : 'external';
  };
  const strip = (u) => {
    if (!u.search) return;
    const keep = [];
    for (const [k, v] of u.searchParams) {
      const name = k.toLowerCase();
      if (!name.startsWith('utm_') && !tracking.has(name)) keep.push([k, v]);
    }
    u.search = keep.length ? new URLSearchParams(keep).toString() : '';
  };
  function href(url) {
    const kind = kindOf(url);
    if (!kind) return url;
    const rule = compiled[kind];
    const u = new URL(url);
    if (rule.tracking === 'strip') strip(u);
    if (kind === 'external') return u.href;
    if (rule.rewrite && moved) {
      let at = u.pathname;
      try {
        at = decodeURI(at);
      } catch {
        // an address with a broken %-escape is looked up as it is written
      }
      const to = moved(at);
      if (typeof to === 'string' && to.startsWith('/') && !to.startsWith('//')) {
        const next = new URL(to, u.origin);
        u.pathname = next.pathname;
        if (next.search) u.search = next.search;
      }
    }
    return u.href;
  }
  /**
   * The address as written: an internal full address becomes a path of the site, unless `path: false`. Slashes and
   * backslashes at the start of the path are one slash: "https://site//elsewhere.example/x" would otherwise become
   * "//elsewhere.example/x", which a browser reads as another site.
   */
  function finish(url) {
    if (typeof url !== 'string' || kindOf(url) !== 'internal' || !compiled.internal.path) return url;
    const u = new URL(url);
    return `${u.pathname.replace(/^[/\\]+/, '/')}${u.search}${u.hash}`;
  }
  /** {target?, rel?} for a link to `url` whose old attributes were `old`. */
  function attrs(url, old = {}) {
    const kind = kindOf(url);
    if (!kind) return {};
    const rule = compiled[kind];
    const out = {};
    if (rule.target === 'keep') {
      const t = String(old.target ?? '').trim().toLowerCase();
      if (TARGETS.includes(t)) out.target = t;
    } else if (rule.target) out.target = rule.target;
    if (rule.rel === 'keep') {
      const words = relWords(old.rel ?? '').filter((w) => REL_WORDS.includes(w));
      if (words.length) out.rel = words.join(' ');
    } else if (rule.rel) out.rel = rule.rel;
    return out;
  }
  return { kindOf, href, finish, attrs };
}
