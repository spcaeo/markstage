// The dev server's messages to open preview pages (Vite's HMR socket), when several people have one open.
//
// The preview has one clone of the site, and it shows one person's unsaved state at a time (site.mjs): when the next
// page load is somebody else's, files in it change, and the dev server tells every open page to load again. Passed on
// as it came, that made two people's pages load each other without end. So each message is read on its way to the
// browser, and one about the clone changing hands is let go: a page is told to load again only when what that person
// would see now (the site's commit, their own unsaved state, the sample pages) is not what their page was made from.
// Anything the dev server says when the clone has not changed lately (its packages were built again, say) passes.
// A change let go (a stylesheet, while the clone shows somebody else's state) may have come with a new commit: a page
// made before that commit is then told to load again, once.
//
// An error is never passed on as it came: it names the page and the words of whoever made it. While a page is loaded
// the clone is that person's alone (the lock in site.mjs), and when the load failed it stays so until the dev server
// has said why (`loaded`), so what it says then is about their page: they are told, and nobody else.
import fs from 'node:fs';
import path from 'node:path';
import { sha1 } from '../util.mjs';

const MAX_MESSAGE = 4 * 1024 * 1024;
/** How long after a change in the clone the dev server's word is about that change (it reads, then writes its store). */
const ABOUT_CHANGE_MS = 10_000;
/** How long the dev server may take to say why a page failed (astro: 0.2 s after its answer), and how long it is kept
 *  for a page whose socket is not open yet. */
const WHY_MS = 2000;
const KEEP_WHY_MS = 30_000;
/** Pages remembered by their preview cookie (the newest). */
const MAX_PAGES = 500;

/** One JSON message as a WebSocket server sends it. */
export function textFrame(message) {
  const body = Buffer.from(JSON.stringify(message));
  const n = body.length;
  const head = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10);
  head[0] = 0x81;
  if (n < 126) head[1] = n;
  else if (n < 65536) (head[1] = 126), head.writeUInt16BE(n, 2);
  else (head[1] = 127), head.writeBigUInt64BE(BigInt(n), 2);
  return Buffer.concat([head, body]);
}

/**
 * Reads what a WebSocket server sends: give it the bytes as they come (the HTTP answer first) and it returns those to
 * pass on. `keep(message)` is asked about each whole JSON text message. Everything else passes as it is, and after
 * something that cannot be read (another answer than 101, an extension, a huge message) all of it does.
 * `switched()`: the server agreed to speak WebSocket; `readable()`: a message can be put in between.
 */
export function messageFilter(keep) {
  let held = Buffer.alloc(0);
  let open = false;
  let blind = false;
  const filter = (chunk) => {
    if (blind) return chunk;
    held = held.length ? Buffer.concat([held, chunk]) : chunk;
    const out = [];
    const rest = () => {
      blind = true;
      out.push(held);
      held = Buffer.alloc(0);
      return Buffer.concat(out);
    };
    const pass = (n) => {
      out.push(held.subarray(0, n));
      held = held.subarray(n);
    };
    if (!open) {
      const end = held.indexOf('\r\n\r\n');
      if (end < 0) return held.length > 65536 ? rest() : Buffer.alloc(0);
      if (!/^HTTP\/1\.1 101 /.test(held.toString('latin1', 0, 13))) return rest();
      open = true;
      pass(end + 4);
    }
    while (held.length >= 2) {
      // an extension's bits, or a mask
      if (held[0] & 0x70 || held[1] & 0x80) return rest();
      let n = held[1] & 0x7f;
      let at = 2;
      if (n >= 126) {
        at = n === 126 ? 4 : 10;
        if (held.length < at) break;
        n = n === 126 ? held.readUInt16BE(2) : Number(held.readBigUInt64BE(2));
      }
      if (n > MAX_MESSAGE) return rest();
      if (held.length < at + n) break;
      let message;
      // a text message in one part
      if (held[0] === 0x81) {
        try {
          message = JSON.parse(held.toString('utf8', at, at + n));
        } catch {
          // not one of ours
        }
      }
      if (message && typeof message === 'object' && !keep(message)) held = held.subarray(at + n);
      else pass(at + n);
    }
    return Buffer.concat(out);
  };
  return Object.assign(filter, { switched: () => open, readable: () => open && !blind });
}

/** A line that names a place on this machine, outside the site ("at x (/opt/…)"). */
const ELSEWHERE = /(?:^|[\s("'=])(?:file:\/\/)?(?:\/|[a-z]:\\)[^\s/\\]+[/\\]/i;

/** The dev server's error as the person may see it: its text only, without this server's folders (`plain`). */
export function plainError(message, plain) {
  const e = message.err ?? {};
  const text = (v) => (typeof v === 'string' ? plain(v) : undefined);
  const line = (v) => (Number.isFinite(v) ? v : undefined);
  return {
    type: 'error',
    err: {
      name: text(e.name),
      message: text(e.message) ?? 'This page could not be drawn.',
      hint: text(e.hint),
      frame: text(e.frame),
      highlightedCode: text(e.highlightedCode),
      docslink: text(e.docslink),
      plugin: text(e.plugin),
      id: text(e.id),
      loc: e.loc && typeof e.loc === 'object' ? { file: text(e.loc.file), line: line(e.loc.line), column: line(e.loc.column) } : undefined,
      stack: (text(e.stack) ?? '').split('\n').filter((l) => !ELSEWHERE.test(l)).join('\n'),
    },
  };
}

/**
 * `filesOf({userId, c, id})`: { rel: text } of what the clone holds besides the commit when it shows that person's
 * state; `plain(text)`: without this server's folders.
 */
export function createPages({ site, filesOf, plain = (t) => t }) {
  /** preview cookie -> what its last page was made from: {userId, c, id, made, late, again} */
  const pages = new Map();
  /** the open sockets, each with the page it belongs to */
  const open = new Set();

  /** Vite's packages, built again: pages that hold the older ones must load again. */
  let deps = { at: 0, hash: null };
  function depsHash() {
    const file = path.join(site.dir, 'node_modules/.vite/deps/_metadata.json');
    try {
      const at = fs.statSync(file).mtimeMs;
      if (at !== deps.at) deps = { at, hash: JSON.parse(fs.readFileSync(file, 'utf8')).browserHash ?? null };
    } catch {
      // none yet, or being written
    }
    return deps.hash;
  }

  const filesHash = (files) => sha1(JSON.stringify(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))));
  /** What this person's page would be made from now; null when it cannot be shown (an unsafe link). */
  function now(p) {
    try {
      return { head: site.head, files: filesHash(filesOf(p)), deps: depsHash() };
    } catch {
      return null;
    }
  }
  const same = (a, b) => !!a && !!b && a.head === b.head && a.files === b.files && a.deps === b.deps;

  /** The page being loaded, or the one that failed last, until the dev server has said why: {page, at, why, heard} */
  let load = null;
  /** The dev server says something failed: about the page that is being loaded, or that just failed, or about none. */
  function failed(message) {
    if (!load || load.why) return;
    // after the load: only while nothing in the clone changed, so it cannot be about somebody else's state
    if (load.at && (site.changedAt > load.at || Date.now() - load.at > KEEP_WHY_MS)) return;
    load.why = plainError(message, plain);
    load.heard?.();
  }
  /** Tells a page why it failed, once: now, or when its socket opens. */
  function tellWhy(p) {
    const { page } = p;
    if (!page.why || Date.now() - page.why.at > KEEP_WHY_MS || !p.ready) return;
    p.tell(page.why.message);
    page.why = null;
  }

  function passes(p, message) {
    if (message.type === 'error') return failed(message), false;
    if (!p) return true;
    if (message.type === 'connected') {
      // after this message itself has gone out
      setImmediate(() => ((p.ready = true), tellWhy(p)));
      return true;
    }
    if (!['full-reload', 'update', 'prune'].includes(message.type)) return true;
    if (Date.now() - site.changedAt > ABOUT_CHANGE_MS) return true;
    const is = now(p);
    // a style put in where the page stands: this person's own only while the clone shows their state
    if (message.type !== 'full-reload') {
      if (!is || is.files === filesHash(site.files)) return true;
      // let go, and with it perhaps a commit this page was made before
      if (is.head !== p.made?.head && is.head !== p.told) {
        p.told = is.head;
        p.tell({ type: 'full-reload', path: '*' });
      }
      return false;
    }
    if (!same(is, p.made)) return true;
    // the page may have been made before the dev server had read the change: once more, and only once for what it shows
    if (!p.late) return false;
    p.late = false;
    p.page.again = true;
    return true;
  }

  return {
    /** A page is being made for this cookie, from what the clone shows now. `late`: the dev server may not have read it all. */
    making(token, { userId, c, id }, late) {
      const p = { userId, c, id };
      p.made = now(p);
      const before = pages.get(token);
      p.again = !!before?.again && same(before.made, p.made);
      p.late = late && !p.again;
      pages.delete(token);
      pages.set(token, p);
      if (pages.size > MAX_PAGES) pages.delete(pages.keys().next().value);
      load = { page: p, at: 0, why: null, heard: null };
    },
    /**
     * That page has been answered; `ok`: it was drawn. In the clone's lock, like `making`: for a page that failed this
     * waits a moment for the dev server to say why, and that person's page is told.
     */
    async loaded(ok) {
      const its = load;
      if (!its) return;
      if (ok) return void (load = null);
      its.at = Date.now();
      const tell = () => {
        its.page.why = { at: Date.now(), message: its.why };
        load = null;
        for (const p of open) if (p.page === its.page) tellWhy(p);
      };
      if (its.why) return tell();
      await new Promise((resolve) => {
        const patience = setTimeout(resolve, WHY_MS);
        its.heard = () => (clearTimeout(patience), tell(), resolve());
      });
    },
    /** A page of this cookie opened its socket: {filter, close}. `write(bytes)`: to the browser. */
    join(token, write) {
      const page = pages.get(token);
      // a copy: the same person's next tab is another page
      const p = page ? { ...page, page } : null;
      const filter = messageFilter((m) => passes(p, m));
      if (p) {
        p.tell = (m) => void (filter.readable() && write(textFrame(m)));
        open.add(p);
      }
      return { filter, close: () => void open.delete(p) };
    },
    /** The people and entries with a page open now. */
    open: () => [...open].map(({ userId, c, id }) => ({ userId, c, id })),
    /** Tells this person's pages of the entry to load again, when they are not what they would be now. */
    reload({ userId, c, id }) {
      for (const p of open) if (p.userId === userId && p.c === c && p.id === id && !same(now(p), p.made)) p.tell({ type: 'full-reload', path: '*' });
    },
  };
}
