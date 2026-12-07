#!/usr/bin/env node
// The shipped redirects hook (`redirects: true` in markstage.config, docs/REDIRECTS.md): the same argv, one JSON line on
// stdin contract as a site's own hook (docs/API.md "The redirects hook"), over the built-in store, one JSON file in the
// repo (default src/site/redirects.json). Run in the site repo: `node builtin.mjs <file> [<origin>]`.
//   {"redirects": [{from, to, status?}]}   add these, or change the new address of a `from` already there
//   {"action": "list"}                     print {"redirects": [{from, to, status?}]}: the paths (the old-id addresses
//                                          such as /?p=12 stay in the file and off the screen); change nothing
//   {"action": "remove", "from": [...]}    remove the redirects from these addresses
// A row that cannot be a redirect answers {"issues": [{message}]} on stdout and exits 1, writing nothing.
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_STATUS, STATUSES, addToStore, badFrom, badTo, compareKey, isIdFrom, parseStore, removeFromStore, storeText } from '@markstage/core/redirects';

const [rel, origin = null] = process.argv.slice(2);
const root = process.cwd();
const file = path.resolve(root, rel ?? '');
if (!rel || !(file === root || file.startsWith(root + path.sep)) || file.split(path.sep).includes('.git')) {
  console.error('The redirects file must be a path inside the site repo.');
  process.exit(2);
}

const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const refuse = (messages) => {
  say({ issues: messages.map((message) => ({ message })) });
  process.exit(1);
};

let text = null;
try {
  text = fs.readFileSync(file, 'utf8');
} catch (e) {
  if (e?.code !== 'ENOENT') throw e;
}
const { redirects: list, issues } = parseStore(text, { origin });
// the file is read as it is when it has a problem in one row: that row is left out of a list, and kept out of a write
// only when it is the row being changed; a file that is not JSON at all is refused for every action but list
if (text !== null && text.trim() && issues.some((m) => /not valid JSON|must be/.test(m))) refuse(issues);

let input = '';
for await (const chunk of process.stdin) input += chunk;
let req;
try {
  req = JSON.parse(input.trim() || '{}');
} catch {
  refuse(['The hook was sent something that is not JSON.']);
}

const write = (next) => {
  const out = storeText(next);
  if (out === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, out);
  fs.renameSync(tmp, file);
};

if (req.action === 'list') {
  say({ redirects: list.filter((r) => !isIdFrom(r.from)).map((r) => ({ from: r.from, to: r.to, status: r.status ?? DEFAULT_STATUS })) });
} else if (req.action === 'remove') {
  if (!Array.isArray(req.from) || req.from.some((f) => typeof f !== 'string')) refuse(['"from" must be a list of old addresses.']);
  write(removeFromStore(list, req.from, { origin }));
} else if (Array.isArray(req.redirects)) {
  const problems = [];
  const adds = [];
  for (const r of req.redirects) {
    const why = typeof r?.from !== 'string' ? 'A redirect needs a "from" address.' : isIdFrom(r.from) ? null : badFrom(r.from);
    const bad = typeof r?.to !== 'string' ? 'A redirect needs a "to" address.' : badTo(r.to);
    if (why || bad) problems.push(`${r?.from ?? '(no address)'}: ${why ?? bad}`);
    else if (r.status !== undefined && !STATUSES.includes(r.status)) problems.push(`${r.from}: the status is one of ${STATUSES.join(', ')}.`);
    else if (compareKey(r.from, origin) === compareKey(r.to, origin)) problems.push(`${r.from} leads to itself.`);
    else adds.push({ from: r.from, to: r.to, ...(r.status ? { status: r.status } : {}) });
  }
  if (problems.length) refuse(problems);
  write(addToStore(list, adds, { origin }));
} else refuse(['Send {"redirects": [...]}, {"action": "list"} or {"action": "remove", "from": [...]}.']);
