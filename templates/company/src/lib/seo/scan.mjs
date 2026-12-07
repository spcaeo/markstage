// Reads the built pages (the .html files in the output folder) into plain facts: title, description, robots,
// canonical, hreflang links, headings, links and dates. The sitemaps, the build checks and the tests all read pages
// this one way, so they agree on what a page says. Plain JavaScript with no dependency: the pages are written by this
// site's own components, so a tag scan is enough.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { decodeEntities, pageOfFile } from './urls.mjs';

const attrsOf = (tag) => {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z:_-][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    if (m.index === 0) continue; // the tag's own name
    out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
};
const tagsOf = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, 'gi'))].map((m) => attrsOf(m[0]));

/** Every .html file under `dir`, as paths relative to it. */
export function htmlFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) out.push(path.relative(dir, p));
    }
  };
  walk(dir);
  return out.sort();
}

/** The 'sha256-...' source a security policy uses for an inline script's exact text. */
export const scriptHash = (text) => `'sha256-${crypto.createHash('sha256').update(text).digest('base64')}'`;

/** Script types the browser runs; JSON-LD and other data blocks are not scripts to a security policy. */
const RUNS = /^(|module|text\/javascript|application\/javascript)$/i;

/** What one built page says. `html` is the file's text; `file` its path in the output folder. */
export function readPage(file, html) {
  // a redirect page Astro writes has no <head> tag: the whole file is its head
  const head = html.match(/<head\b[\s\S]*?<\/head>/i)?.[0] ?? (/<meta[^>]*http-equiv=["']?refresh/i.test(html) ? html : '');
  const body = (html.match(/<body\b[\s\S]*<\/body>/i)?.[0] ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, '');
  const metas = tagsOf(head, 'meta');
  const meta = (key, value = 'name') => metas.find((m) => m[value] === key)?.content;
  const links = tagsOf(head, 'link');
  const robots = (meta('robots') ?? '').split(',').map((r) => r.trim().toLowerCase()).filter(Boolean);
  // inline scripts that run (no src), whole page: their hashes, and any event-handler attribute (onclick="...")
  const inlineScripts = [...html.matchAll(/<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/\ssrc=/.test(m[1]) && RUNS.test(attrsOf(`<script ${m[1]}>`).type ?? ''))
    .map((m) => scriptHash(m[2]));
  const ld = [...head.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  return {
    file: file.replace(/\\/g, '/'),
    path: file === '404.html' ? '/404/' : pageOfFile(file),
    lang: html.match(/<html[^>]*\slang="([^"]*)"/i)?.[1] ?? '',
    title: decodeEntities(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim(),
    description: meta('description'),
    robots,
    indexable: !robots.some((r) => r === 'noindex' || r === 'none'),
    canonical: links.find((l) => l.rel === 'canonical')?.href,
    hreflang: links.filter((l) => l.rel === 'alternate' && l.hreflang).map((l) => ({ hreflang: l.hreflang, href: l.href })),
    // a redirect page (Astro writes one for each entry of `redirects`): a refresh meta and nothing to index
    redirect: metas.some((m) => m['http-equiv']?.toLowerCase() === 'refresh'),
    h1: (body.match(/<h1\b/gi) ?? []).length,
    links: tagsOf(body, 'a').map((a) => a.href).filter((h) => h !== undefined),
    jsonLd: ld,
    modified: meta('article:modified_time', 'property') ?? meta('og:updated_time', 'property') ?? ld.map((j) => j.match(/"dateModified":"([^"]+)"/)?.[1]).find(Boolean),
    ogImage: meta('og:image', 'property'),
    inlineScripts,
    eventHandlers: (body.match(/<[a-z][^>]*\son[a-z]+\s*=/gi) ?? []).length,
  };
}

/** Every built page under `dir`, redirect pages included. Files that are not pages (a search engine's verification file) are left out. */
export function readSite(dir) {
  return htmlFiles(dir).flatMap((f) => {
    const html = fs.readFileSync(path.join(dir, f), 'utf8');
    const isPage = (/<html[\s>]/i.test(html) && /<head[\s>]/i.test(html)) || /<meta[^>]*http-equiv=["']?refresh/i.test(html);
    return isPage ? [readPage(f, html)] : [];
  });
}
