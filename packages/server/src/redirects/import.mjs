// Redirects imported from another tool's list (docs/REDIRECTS.md "Importing redirects"): a Rank Math or Redirection CSV, or
// the old-id list the WordPress importer wrote. One function for the Redirects screen's Import and for
// `markstage-server redirects import`: read the file (core redirects-import.mjs), say what would change, and (not on a dry
// run) give the new ones to the site's redirects hook in one go and commit them as one. Rows that cannot be redirects are
// named with their row number, never dropped without a word; an address the site already redirects elsewhere keeps its
// place unless `replace` is set. The caller holds nothing: the repo lock is taken here.
import { badTo, buildRules, compareKey, importCsv, importIds, isIdFrom, parseStore } from '@markstage/core/redirects';
import { HttpError } from '../util.mjs';

const MAX_TEXT = 8_000_000;
const MAX_ROWS = 20_000;

/** Reads the text as the format says ('rankmath', 'redirection', 'ids'), or by its shape when none is given. */
export function readImport(text, { format = null, origin = null } = {}) {
  if (typeof text !== 'string' || !text.trim()) throw new HttpError(422, 'invalid', 'The file is empty.');
  if (text.length > MAX_TEXT) throw new HttpError(413, 'too-large', 'The file is too big (at most 8 MB).');
  const asIds = format === 'ids' || (!format && /^\s*\{/.test(text));
  if (asIds) {
    let doc;
    try {
      doc = JSON.parse(text);
    } catch {
      throw new HttpError(422, 'invalid', 'The file is not JSON. The old-id list the WordPress importer wrote (markstage/import/<source>.json) is.');
    }
    return { kind: 'ids', ...importIds(doc) };
  }
  if (format && !['rankmath', 'redirection', 'csv'].includes(format)) throw new HttpError(422, 'invalid', 'The format is rankmath, redirection or ids.');
  return { kind: 'csv', ...importCsv(text, { origin }) };
}

/**
 * Imports `text`. Returns {kind, added, changed, same, kept, skipped, chains, loops, dry, commit, files}: `added` the new rows,
 * `changed` the rows that replaced another address (with `replace`), `kept` the rows left alone because the site already
 * redirects that old address elsewhere, `same` the rows it already had.
 */
export async function importRedirects(app, ctx, { text, format = null, replace = false, dry = false, label = 'a file' }) {
  const { config, git, repoLock, audit } = app;
  const hook = app.redirectsHook;
  if (!config.redirects) throw new HttpError(409, 'not-set-up', 'This site has no redirects hook (redirects: true in markstage.config, docs/REDIRECTS.md).');
  const origin = hook.origin();
  const read = readImport(text, { format, origin });
  if (read.issues.length) throw new HttpError(422, 'invalid', read.issues[0], { issues: read.issues });
  if (read.redirects.length > MAX_ROWS) throw new HttpError(422, 'invalid', `Too many redirects in one file (at most ${MAX_ROWS}).`);
  const builtin = Boolean(config.redirects.builtin);
  const skipped = [...read.skipped];

  const run = async () => {
    const stored = builtin ? parseStore(app.store.readRel(config.redirects.file), { origin }).redirects : (await hook.list()).redirects;
    const have = new Map(stored.map((r) => [compareKey(r.from, origin), r]));
    const out = { kind: read.kind, added: [], changed: [], same: [], kept: [], skipped, chains: 0, loops: [], dry, commit: null, files: [] };
    const seen = new Set();
    for (const r of read.redirects) {
      const key = compareKey(r.from, origin);
      if (isIdFrom(r.from) && !builtin) {
        skipped.push({ row: r.from, from: r.from, why: 'An old id address needs the built-in redirects (redirects: true); this site’s own hook keeps paths only.' });
        continue;
      }
      if (badTo(r.to) || key === null) {
        skipped.push({ row: r.from, from: r.from, why: 'Not a usable old address and new address.' });
        continue;
      }
      if (key === compareKey(r.to, origin)) {
        skipped.push({ row: r.from, from: r.from, why: 'It leads to itself.' });
        continue;
      }
      if (seen.has(key)) {
        skipped.push({ row: r.from, from: r.from, why: 'The file redirects this address twice; the first is used.' });
        continue;
      }
      seen.add(key);
      const was = have.get(key);
      if (!was) out.added.push(r);
      else if (compareKey(was.to, origin) === compareKey(r.to, origin) || was.to === r.to) out.same.push(r);
      else if (replace) out.changed.push({ ...r, was: was.to });
      else out.kept.push({ ...r, was: was.to });
    }
    const after = [...stored.filter((s) => !out.changed.some((c) => compareKey(c.from, origin) === compareKey(s.from, origin))), ...out.added, ...out.changed];
    const rules = buildRules(after, { origin });
    out.chains = rules.chains;
    out.loops = rules.loops;
    const write = [...out.added, ...out.changed];
    if (dry || !write.length) return out;
    const before = await git.dirty();
    out.files = await hook.apply({ add: write.map((r) => ({ from: r.from, to: r.to, ...(r.status ? { status: r.status } : {}) })) }, before, 'nothing was imported');
    if (out.files.length) {
      out.commit = await git.commit(out.files, `Redirects: import ${write.length} from ${label}`, { name: ctx.user?.name ?? 'Markstage', email: ctx.user?.email ?? config.git.committerEmail });
      audit.log(ctx, 'redirects.import', { target: label, detail: { added: out.added.length, changed: out.changed.length, commit: out.commit } });
    }
    return out;
  };
  return dry ? run() : repoLock.run(run);
}
