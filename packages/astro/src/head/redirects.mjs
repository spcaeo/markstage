// The built-in redirects store at the end of `astro build` (docs/REDIRECTS.md): with `redirects: true` in markstage.config
// the build reads the store (src/site/redirects.json) and writes, into the output folder, from the rules with their chains
// followed: `_redirects` (Netlify, Cloudflare Pages), a small redirect page at each old path (a static host that reads no
// redirect file) and, with `redirects.nginx`, `redirects.nginx` (two maps). A file or page the site built itself is never
// written over, and the build log says which were kept. A file with a problem stops the build, naming each problem.
import fs from 'node:fs';
import path from 'node:path';
import { buildRules, netlifyText, nginxText, parseStore, refreshFile, refreshPage, spreadLocales } from '@markstage/core/redirects';

/** The store read and checked; a file with a problem stops the build with every problem listed. */
export function loadRedirectStore(cfg) {
  const store = cfg.redirectStore;
  const origin = cfg.siteUrl ? new URL(cfg.siteUrl).origin : null;
  let text = null;
  try {
    text = fs.readFileSync(store.absFile, 'utf8');
  } catch (e) {
    if (e?.code !== 'ENOENT') throw e;
  }
  const { redirects, issues } = parseStore(text, { origin });
  if (issues.length) throw new Error(`markstage: ${store.file} has ${issues.length === 1 ? 'a problem' : `${issues.length} problems`}:\n${issues.map((i) => `  ${i}`).join('\n')}`);
  return { redirects, origin };
}

/** Writes `text` at the site path `p` under outDir unless a file is already there; true when written. */
function writeNew(outDir, p, text, kept) {
  const file = path.join(outDir, ...p.split('/').filter(Boolean));
  if (!file.startsWith(outDir + path.sep)) throw new Error(`markstage: ${p} is outside the output folder.`);
  if (fs.existsSync(file)) {
    kept.push(p);
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return true;
}

/** Runs the redirects step over the built site in outDir. Returns what it did, for the log and the tests. */
export function buildRedirects({ cfg, outDir, logger = console }) {
  const store = cfg.redirectStore;
  const { redirects, origin } = loadRedirectStore(cfg);
  outDir = path.resolve(outDir);
  const { rules, chains, loops } = buildRules(spreadLocales(redirects, cfg.locales, store.locales), { origin });
  const kept = [];
  const done = { rules: rules.length, chains, loops: loops.length, file: false, pages: 0, nginx: false, kept };
  if (rules.length) {
    done.file = writeNew(outDir, '/_redirects', netlifyText(rules), kept);
    if (store.pages && cfg.siteUrl) {
      for (const r of rules) {
        const rel = refreshFile(r.from);
        if (rel && writeNew(outDir, `/${rel}`, refreshPage({ to: r.to, siteUrl: cfg.siteUrl }), kept)) done.pages++;
      }
    }
    if (store.nginx) done.nginx = writeNew(outDir, '/redirects.nginx', nginxText(rules), kept);
  }
  for (const [from, to] of loops) logger.warn(`Markstage redirects: ${from} leads to ${to}, which leads back (or to itself), so no redirect was written for it.`);
  if (kept.length) logger.warn(`Markstage redirects: the site builds ${kept.length === 1 ? 'this file' : 'these files'} itself, so ${kept.length === 1 ? 'it was' : 'they were'} kept: ${kept.join(', ')}`);
  logger.info(`Markstage redirects: ${rules.length} rules (${chains} chain${chains === 1 ? '' : 's'} followed), ${done.pages} redirect pages${store.nginx ? ', redirects.nginx' : ''}`);
  return done;
}
