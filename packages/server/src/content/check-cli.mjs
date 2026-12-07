// `markstage-server validate [<collection>[/<id>]] [--json]`: the site's own Astro schema (site config
// `schema: { astro }`) run on the entries on disk, free and with no database change. It prints one line per entry the
// schema refuses (the field's dotted path and what is wrong) and exits 1 when any entry is refused, so it fits a
// pre-commit hook or CI. Only JSON collections that have a schema are checked; the others are said to be left out.

/** The result of checking the named entries: [{ collection, id, ok, issues }], and the collections left out. */
export function checkEntries(app, target) {
  const [collectionId, id] = target ? String(target).split('/') : [];
  const all = app.store.collections;
  const picked = collectionId ? all.filter((c) => c.id === collectionId) : all;
  if (collectionId && !picked.length) throw new Error(`"${collectionId}" is not a collection of this site (${all.map((c) => c.id).join(', ') || 'none'}).`);
  const checked = picked.filter((c) => typeof c.check === 'function');
  const results = [];
  for (const c of checked) {
    const ids = id ? [id] : app.store.ids(c);
    for (const entryId of ids) {
      let data;
      try {
        data = JSON.parse(app.store.read(c, entryId).text);
      } catch (e) {
        results.push({ collection: c.id, id: entryId, ok: false, issues: [{ path: '', message: `The file is not valid JSON: ${e.message}` }] });
        continue;
      }
      results.push({ collection: c.id, id: entryId, ...c.check(data) });
    }
  }
  return { results, left: picked.filter((c) => typeof c.check !== 'function').map((c) => c.id) };
}

export async function validateCommand(app, args, out = console.log) {
  const target = args.find((a) => !a.startsWith('--'));
  const { results, left } = checkEntries(app, target);
  const bad = results.filter((r) => !r.ok);
  if (args.includes('--json')) {
    out(JSON.stringify({ checked: results.length, refused: bad.length, results: bad, leftOut: left }, null, 2));
    return bad.length ? 1 : 0;
  }
  for (const r of bad) {
    out(`${r.collection}/${r.id}`);
    for (const i of r.issues) out(`  ${i.path || '(the file)'}: ${i.message}`);
  }
  if (!results.length) out(`Nothing to check${left.length ? `: ${left.join(', ')} ${left.length === 1 ? 'has' : 'have'} no schema (site config \`schema\`)` : ''}.`);
  else out(`${results.length} ${results.length === 1 ? 'entry' : 'entries'} checked, ${bad.length ? `${bad.length} refused by the schema` : 'all fine'}${left.length ? `; no schema for ${left.join(', ')}` : ''}.`);
  return bad.length ? 1 : 0;
}
