// `markstage check tokens [--root <site>] [--json]`: reads the site's `design` from markstage.config and runs the design-value
// check (check-tokens.mjs, docs/DESIGN-TOKENS.md). Exit 0 when the components follow the tokens, 1 with a list of problems.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONFIG_FILES } from '@markstage/core/site-config';
import { CHECK_DEFAULTS, checkTokens } from './check-tokens.mjs';

const list = (v, what) => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !x)) throw new Error(`design.check.${what} must be a list of paths or values.`);
  return v;
};

/** The check's settings from `design` in the site's config: {tokens, options}, or null when the site has no design.tokens. */
export function tokenSettings(design) {
  if (!design || typeof design.tokens !== 'string' || !design.tokens.trim()) return null;
  const c = design.check ?? {};
  if (typeof c !== 'object' || Array.isArray(c)) throw new Error('design.check must be an object.');
  for (const k of Object.keys(c)) if (!(k in CHECK_DEFAULTS)) throw new Error(`design.check.${k} is not a setting (${Object.keys(CHECK_DEFAULTS).join(', ')}).`);
  if (c.semantic !== undefined && c.semantic !== false && !/^--[a-z][\w-]*-?$/i.test(c.semantic)) throw new Error('design.check.semantic is the prefix of a semantic colour, such as "--color-", or false to leave the rule off.');
  if (c.sizes !== undefined && typeof c.sizes !== 'boolean') {
    if (!c.sizes || typeof c.sizes !== 'object' || Array.isArray(c.sizes)) throw new Error('design.check.sizes must be true, false, or { check: [property names], ignore: [property names] }.');
    for (const k of Object.keys(c.sizes)) if (k !== 'check' && k !== 'ignore') throw new Error(`design.check.sizes.${k} is not a setting (check, ignore).`);
    for (const k of ['check', 'ignore']) if (c.sizes[k] !== undefined && (!Array.isArray(c.sizes[k]) || c.sizes[k].some((x) => typeof x !== 'string' || !x))) throw new Error(`design.check.sizes.${k} must be a list of property names, such as ["margin*", "gap"].`);
  }
  if (c.componentTokens !== undefined && (!Array.isArray(c.componentTokens) || c.componentTokens.some((x) => typeof x !== 'string' || !x.startsWith('--')))) throw new Error('design.check.componentTokens must be a list of custom-property prefixes, such as ["--card-", "--btn-"].');
  const options = { ...(list(c.include, 'include') && { include: c.include }), ...(list(c.exclude, 'exclude') && { exclude: c.exclude }), ...(list(c.tokens, 'tokens') && { tokens: c.tokens }), ...(list(c.allow, 'allow') && { allow: c.allow }), ...(c.componentTokens !== undefined && { componentTokens: c.componentTokens }), ...(c.semantic !== undefined && { semantic: c.semantic }), ...(c.sizes !== undefined && { sizes: c.sizes }) };
  return { tokens: design.tokens.trim(), options };
}

let runs = 0;

/** Runs the command; returns the exit code. `out` and `err` write a line (the console by default). */
export async function runCheckTokens(args, { out = (s) => console.log(s), err = (s) => console.error(s) } = {}) {
  const at = args.indexOf('--root');
  const root = path.resolve(at >= 0 ? args[at + 1] ?? '' : process.cwd());
  const file = CONFIG_FILES.map((f) => path.join(root, f)).find((f) => fs.existsSync(f));
  if (!file) {
    err(`No markstage.config in ${root}. Run this in the site, or give --root <site>.`);
    return 2;
  }
  const mod = await import(`${pathToFileURL(file).href}?run=${++runs}`);
  let settings;
  try {
    settings = tokenSettings((mod.default ?? mod).design);
  } catch (e) {
    err(`${path.basename(file)}: ${e.message}`);
    return 2;
  }
  if (!settings) {
    out('This site has no design.tokens in markstage.config, so there is nothing to check. Name the tokens file there: design: { tokens: "src/styles/tokens.css" }.');
    return 0;
  }
  const r = checkTokens({ root, ...settings });
  if (args.includes('--json')) out(JSON.stringify({ ok: !r.problems.length, files: r.files, tokens: r.tokens, problems: r.problems }, null, 2));
  else {
    for (const p of r.problems) out(`${p.file}:${p.line}  ${p.rule}  ${p.message}`);
    out(r.problems.length ? `\n${r.problems.length} problem${r.problems.length === 1 ? '' : 's'} in ${r.files} file${r.files === 1 ? '' : 's'} checked (${r.tokens} tokens in ${settings.tokens}).` : `${r.files} file${r.files === 1 ? '' : 's'} checked against ${r.tokens} tokens in ${settings.tokens}: every colour and size comes from a token.`);
  }
  return r.problems.length ? 1 : 0;
}
