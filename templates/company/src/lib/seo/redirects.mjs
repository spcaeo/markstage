// Old addresses that now lead to a new one: src/site/redirects.json. They become Astro's `redirects` (a small page
// with a refresh and a canonical link, for hosts that read none of the rest) and a `_redirects` file in the build
// (the host's own, fast kind of redirect: Netlify and Cloudflare Pages read it; other hosts ignore it).
//   { "redirects": [ { "from": "/old/", "to": "/new/", "status": 301 } ] }
// A regional copy with every page gets the same rules under its prefix, so /en-gb/old/ leads to /en-gb/new/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { i18n as siteI18n } from './i18n.mjs';
import redirectFile from '../../site/redirects.json' with { type: 'json' };

const STATUSES = new Set([301, 302, 307, 308]);
const isPagePath = (p) => p.startsWith('/') && !p.startsWith('//');

/**
 * The rules, checked and spread over every copy that has every page. A mistake stops the build with the list.
 * @returns {{ from: string, to: string, status: number }[]}
 */
export function loadRedirects(data = redirectFile.redirects, i18n = siteI18n) {
  const problems = [];
  const seen = new Set();
  for (const [i, r] of data.entries()) {
    const at = `redirects[${i}]`;
    if (typeof r?.from !== 'string' || !isPagePath(r.from) || !r.from.endsWith('/')) problems.push(`${at}.from must be an address on this site that ends in "/" (got ${JSON.stringify(r?.from)})`);
    else if (r.from.split('/').some((s) => /^\.+$/.test(s))) problems.push(`${at}.from has a dot segment`);
    if (typeof r?.to !== 'string' || !(isPagePath(r.to) || /^https?:\/\//.test(r.to))) problems.push(`${at}.to must be an address on this site or a full address (got ${JSON.stringify(r?.to)})`);
    if (r?.status !== undefined && !STATUSES.has(r.status)) problems.push(`${at}.status must be 301, 302, 307 or 308`);
    if (r?.from === r?.to) problems.push(`${at} leads to itself (${r.from})`);
    if (typeof r?.from === 'string' && seen.has(r.from)) problems.push(`${at}.from ${r.from} is listed twice`);
    seen.add(r?.from);
  }
  const froms = new Set(data.map((r) => r.from));
  for (const [i, r] of data.entries()) if (froms.has(r.to)) problems.push(`redirects[${i}]: ${r.from} leads to ${r.to}, which is itself redirected (a chain: point it at the final address)`);
  if (problems.length) throw new Error(`src/site/redirects.json has problems:\n- ${problems.join('\n- ')}`);

  const rules = [];
  for (const copy of i18n.LOCALES.filter((l) => l.everyPage)) {
    for (const r of data) {
      const own = i18n.localeOf(r.from);
      // a rule already written for one copy ('/en-gb/old/') is kept as it is; the others are spread
      if (own !== i18n.DEFAULT_LOCALE) {
        if (copy === own) rules.push({ from: r.from, to: r.to, status: r.status ?? 301 });
        continue;
      }
      rules.push({ from: `${copy.prefix}${r.from}`, to: isPagePath(r.to) && i18n.localeOf(r.to) === i18n.DEFAULT_LOCALE ? `${copy.prefix}${r.to}` : r.to, status: r.status ?? 301 });
    }
  }
  return rules;
}

/** The `redirects` option of astro.config.mjs. */
export function astroRedirects(rules = loadRedirects()) {
  return Object.fromEntries(rules.map((r) => [r.from, { status: r.status, destination: r.to }]));
}

/** The text of the `_redirects` file. */
export function redirectsFileText(rules = loadRedirects()) {
  const width = Math.max(0, ...rules.map((r) => r.from.length)) + 2;
  return `${rules.map((r) => `${r.from.padEnd(width)}${r.to} ${r.status}`).join('\n')}${rules.length ? '\n' : ''}`;
}

/** An Astro integration that writes `_redirects` into the build. */
export function redirectFiles() {
  return {
    name: 'site-redirects',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const rules = loadRedirects();
        if (rules.length) fs.writeFileSync(path.join(fileURLToPath(dir), '_redirects'), redirectsFileText(rules));
      },
    },
  };
}
