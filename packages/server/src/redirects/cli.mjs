// `markstage-server redirects import <file> [--from rankmath|redirection|ids] [--replace] [--dry] --as <email>` (docs/REDIRECTS.md
// "Importing redirects"): the same import as the Redirects screen's, as the person named by --as, committed as one.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../util.mjs';
import { importRedirects } from './import.mjs';

const USAGE = `Usage:
  markstage-server redirects import <file> [--from rankmath|redirection|ids] [--replace] [--dry] --as <email>
<file> is a CSV exported from Rank Math or Redirection (or taken from WPGraphQL), or the old-id list the WordPress importer wrote
(markstage/import/<source>.json). --dry shows what would change and writes nothing. --replace also changes an old
address the site already redirects elsewhere (otherwise it keeps its place).`;

const value = (args, flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The lines that say what an import did or would do (the CLI prints them; the screen has its own words). */
export function importLines(r) {
  const out = [`${plural(r.added.length, 'redirect')} ${r.dry ? 'would be added' : 'added'}${r.changed.length ? `, ${plural(r.changed.length, 'changed')} to a new address` : ''}, ${r.same.length} already there${r.kept.length ? `, ${r.kept.length} kept as they were (the site redirects them elsewhere; --replace changes them)` : ''}, ${r.skipped.length} left out.`];
  for (const s of r.skipped) out.push(`  left out ${typeof s.row === 'number' ? `row ${s.row}` : s.row} (${s.from}): ${s.why}`);
  for (const k of r.kept) out.push(`  kept ${k.from}: it goes to ${k.was}, the file says ${k.to}`);
  if (r.chains) out.push(`${plural(r.chains, 'redirect')} ${r.chains === 1 ? 'is' : 'are'} in a chain. The files the build writes skip the extra hops; the Redirects screen shows the final address.`);
  for (const [from, to] of r.loops) out.push(`  a loop: ${from} leads to ${to}, which leads back. No redirect is written for it.`);
  return out;
}

export async function redirectsCommand(app, args, { out = console.log } = {}) {
  if (args[0] !== 'import' || !args[1] || args[1].startsWith('--')) throw new Error(USAGE);
  const file = path.resolve(args[1]);
  if (!fs.existsSync(file)) throw new Error(`There is no file ${args[1]}.`);
  const email = value(args, '--as');
  const row = email ? app.db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(email) : null;
  if (!row || row.disabled) throw new Error('Say who does it: --as <email of an account on this server>.');
  const ctx = { user: app.users.toPublic(row), ip: null, userAgent: 'markstage-server redirects', status: 200, query: new URLSearchParams(), params: {}, req: { headers: {} } };
  let r;
  try {
    r = await importRedirects(app, ctx, { text: fs.readFileSync(file, 'utf8'), format: value(args, '--from') ?? null, replace: args.includes('--replace'), dry: args.includes('--dry'), label: path.basename(file) });
  } catch (e) {
    if (e instanceof HttpError) throw new Error(e.message);
    throw e;
  }
  for (const l of importLines(r)) out(l);
  if (r.dry) out('Dry run, nothing written.');
  else if (r.commit) out(`Committed as ${r.commit.slice(0, 7)}. Build and deploy the site to publish them (any change saved in the editor does).`);
  return 0;
}
