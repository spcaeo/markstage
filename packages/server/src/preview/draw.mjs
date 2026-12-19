// The page with unsaved changes (issue #35; docs/API-PREVIEW.md): the pages editor sends what it has not saved, and
// gets the page as it would be, drawn by the preview's dev server in memory.
//
//   CMS  POST /markstage/api/preview/:c/:id/draw  { baseVersion, changes } -> { used: true, html } | { used: false }
//
// The draft lives as long as this one request: it is checked exactly as a save is (entries.prepare: the role, the
// locks, code added to the page, links, the site's own check), handed to the dev server with the key that server was
// started with, and dropped with the answer. It is not written to the content repo, the preview clone, git or the
// database, and no address shows it: the page goes back to the person who sent the changes and to nobody else.
//
// Limits: 2 MB of changes, 16 MB of page, 20 s to draw. One drawing per person and page waits at a time (a newer one
// takes its place), 3 pages per person, 20 in all. A drawing has its place before its draft is checked, as the site's
// own check is a process of its own: one at a time per person, 3 in all. A drawing that was overtaken, or whose asker
// has gone, is left out: before its check, and again before it is drawn. One the dev server has begun is never given
// up on from here: the dev server would go on with it all the same, so its place, and the clone, are kept until it
// answers, which it does after 20 s at most. A page that still runs then has a place there (draft-draw.mjs).
//
// With several server processes (docs/SCALING.md) the dev server runs beside the preview's listener, so a process
// without it passes the request, as it came, to the one on this machine that has it, which checks it all again.
import http from 'node:http';
import { isPagePath } from '@markstage/core/page-path';
import { HttpError, badRequest, conflict, notFound } from '../util.mjs';

/** The dev server's side: packages/astro/src/draft-draw.mjs. */
export const DRAW_PATH = '/__markstage/draw';
export const KEY_HEADER = 'x-markstage-draw-key';
const RELAYED = 'x-markstage-relayed';
const MAX_BODY = 2 * 1024 * 1024;
const MAX_ANSWER = 40 * 1024 * 1024;
const DRAW_MS = 20_000;
const MAX_PER_PERSON = 3;
const MAX_WAITING = 20;
const MAX_CHECKS = 3;

const busy = () => new HttpError(429, 'busy', 'The preview is busy. Try again in a moment.');
const gone = () => new HttpError(409, 'superseded', 'A newer version of this page is being drawn.');
const unavailable = () => new HttpError(503, 'unavailable', 'The preview is not answering.');

/** One JSON request on this machine: {status, text}. Rejects when it fails, is too large or takes too long. */
function call({ port, host = '127.0.0.1', path, headers, body, timeoutMs, signal }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, path, method: 'POST', headers: { ...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }, signal }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > MAX_ANSWER) req.destroy(new Error('too large'));
        else chunks.push(c);
      });
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { timeout: true })), timeoutMs);
    req.on('error', reject);
    req.on('close', () => clearTimeout(timer));
    req.end(body);
  });
}

/** A few at once (`max`), one per person; those who wait go in the order they came. */
function createGate(max) {
  const inside = new Set();
  const waiting = [];
  const next = () => {
    for (let i = 0; i < waiting.length && inside.size < max; ) {
      if (inside.has(waiting[i].userId)) i++;
      else {
        const [w] = waiting.splice(i, 1);
        inside.add(w.userId);
        w.go();
      }
    }
  };
  return {
    /** Runs `fn` when it is its turn. `job.unqueue`: leaves the queue (the promise is then never settled). */
    async run(job, fn) {
      await new Promise((go) => {
        const w = { userId: job.userId, go };
        job.unqueue = () => void (waiting.includes(w) && waiting.splice(waiting.indexOf(w), 1));
        waiting.push(w);
        next();
      });
      try {
        return await fn();
      } finally {
        inside.delete(job.userId);
        next();
      }
    },
  };
}

/**
 * `coll(id)`: the collection; `pageOf(c, id, summary)`: the page it is shown on; `devPaths`: what of the dev server is
 * never asked for (dev-paths.mjs); `plain(text)`: without this server's folders; `borrow(userId, c, id)`: in the
 * clone's lock, the clone shows this person's state of the entry (as their page in the frame does) and runs: its
 * port; `giveBack()`: after it, the clone shows what it showed before; `here()`: the preview's listener runs in this process.
 */
export function createDraw(app, entries, { site, coll, pageOf, devPaths, plain, borrow, giveBack, here }) {
  const { config, store, db } = app;
  /** person and page -> the newest drawing of it: {userId, drawing, dropped, drop} */
  const jobs = new Map();
  /** every drawing that has a place: the newest ones, and those the dev server is at while a newer one waits */
  const places = new Set();
  const checks = createGate(MAX_CHECKS);

  /** The process of this machine that runs the preview's listener draws it. */
  async function relay(ctx) {
    if (ctx.req.headers[RELAYED]) throw unavailable();
    const owner = app.cluster?.holder('primary')?.owner;
    const at = owner && owner !== app.cluster.id ? db.prepare('SELECT port, machine FROM server_processes WHERE id = ?').get(owner) : null;
    if (!at?.port || at.machine !== app.cluster.machine) throw unavailable();
    const headers = { [RELAYED]: '1' };
    for (const k of ['host', 'origin', 'referer', 'cookie', 'x-csrf-token', 'user-agent', 'x-forwarded-for']) if (ctx.req.headers[k]) headers[k] = ctx.req.headers[k];
    const host = ['0.0.0.0', '::', undefined, null, ''].includes(config.host) ? '127.0.0.1' : config.host;
    let r;
    let body;
    try {
      r = await call({ host, port: at.port, path: ctx.req.url, headers, body: JSON.stringify(ctx.body), timeoutMs: (config.preview.startSeconds + 60) * 1000, signal: leaving(ctx) });
      body = JSON.parse(r.text);
    } catch {
      throw unavailable();
    }
    if (r.status !== 200) {
      const { error = 'unavailable', message = 'The preview is not answering.', ...extra } = body;
      throw new HttpError(r.status, error, message, extra);
    }
    return body;
  }

  /** Aborts when the person's browser gave this request up (they changed something else, or left). */
  function leaving(ctx) {
    const c = new AbortController();
    if (ctx.res.destroyed) c.abort();
    ctx.res.once('close', () => c.abort());
    return c.signal;
  }

  /** `check()`: the draft's data after a save's checks. Takes a place first, and gives it back however this ends. */
  async function draw(ctx, c, id, path, check) {
    const userId = ctx.user.id;
    const key = `${userId}/${c.id}/${id}`;
    const before = jobs.get(key);
    // the newest is the one that counts; one the dev server is drawing is left to its end (its asker has usually gone)
    if (before && !before.drawing) before.drop();
    const others = [...places].filter((j) => j.key !== key || j.drawing);
    if (others.length >= MAX_WAITING || others.filter((j) => j.userId === userId).length >= MAX_PER_PERSON) throw busy();
    const signal = leaving(ctx);
    const job = { key, userId, drawing: false, dropped: false };
    const free = () => {
      places.delete(job);
      if (jobs.get(key) === job) jobs.delete(key);
    };
    const left = new Promise((_, reject) => {
      job.drop = () => {
        job.dropped = true;
        job.unqueue?.();
        // it may stand in the clone's queue a while yet: without its draft
        job.data = check = null;
        free();
        reject(gone());
      };
    });
    left.catch(() => {});
    jobs.set(key, job);
    places.add(job);
    const leave = () => void (job.drawing || job.drop());
    signal.addEventListener('abort', leave);
    if (signal.aborted) leave();
    const wanted = () => {
      if (job.dropped || signal.aborted) throw gone();
    };
    const run = (async () => {
      wanted();
      job.data = await checks.run(job, () => (wanted(), check()));
      wanted();
      return site.lock.run(async () => {
        wanted();
        job.drawing = true;
        try {
          const port = await borrow(userId, c.id, id);
          wanted();
          // without `signal`: see the top of this file
          return await call({ port, path: DRAW_PATH, headers: { [KEY_HEADER]: site.drawKey }, body: JSON.stringify({ path, collection: c.id, id, data: job.data }), timeoutMs: DRAW_MS + 2000 });
        } finally {
          giveBack();
        }
      });
    })();
    try {
      return await Promise.race([run, left]);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e?.timeout) throw new HttpError(504, 'not-drawn', 'The page took too long to draw.');
      if (signal.aborted) throw gone();
      console.error(`[markstage] preview draw: ${String(e?.message ?? e).split('\n')[0]}`);
      throw unavailable();
    } finally {
      run.catch(() => {});
      free();
    }
  }

  async function route(ctx) {
    const c = coll(ctx.params.c);
    if (!c) throw notFound('No such collection.');
    const { id } = ctx.params;
    const file = store.read(c, id);
    const summary = store.summarize(c, id, file.text);
    // the right to edit comes first: without it nothing more is said about the entry
    entries.assertEditable(ctx, c, summary);
    if (c.format !== 'json') throw new HttpError(409, 'not-a-page', 'Only pages made of fields are drawn with unsaved changes.');
    if (!site || config.devNoAuth) throw new HttpError(409, 'no-preview', 'This server has no preview (preview.origin in the server config).');
    const { baseVersion, changes } = ctx.body;
    if (!Array.isArray(changes)) throw badRequest('Send the unsaved changes as a list of `changes`.');
    if (baseVersion !== file.version) throw conflict('This entry changed since you opened it. Reload to see the latest.', { version: file.version });
    const path = pageOf(c, id, summary);
    if (!path) throw new HttpError(409, 'no-url', 'This collection has no page URL to preview.');
    // the dev server is asked for it directly, not through the preview origin: the same addresses are refused here
    if (!isPagePath(path) || devPaths.refusal(new URL(path, 'http://localhost'))) throw new HttpError(409, 'no-url', 'This page has no address it can be drawn at before it is saved.');
    if (!here()) return relay(ctx);
    const r = await draw(ctx, c, id, path, async () => {
      // the file as it is when its turn comes; the same checks, in the same order, as the save these changes will be
      const now = store.read(c, id);
      if (now.version !== baseVersion) throw conflict('This entry changed since you opened it. Reload to see the latest.', { version: now.version });
      const { text } = await entries.prepare(ctx, c, id, now, { build: (current) => entries.textFromBody(c, current.text, { changes }) });
      if (Buffer.byteLength(text) > MAX_BODY) throw new HttpError(413, 'too-large', 'This page is too large to be drawn before it is saved.');
      return JSON.parse(text);
    });
    // the dev server still runs pages that were given up on
    if (r.status === 429) throw busy();
    let drawn = null;
    try {
      drawn = r.status === 200 ? JSON.parse(r.text) : null;
    } catch {
      // the site's own page: it has no such address
    }
    // a site whose @markstage/astro is from before this, or whose route does not ask for it (draftOf);
    // one that broke before it got to ask is not that
    if (!drawn || (!drawn.used && !drawn.problem && drawn.status < 500)) return { used: false };
    if (drawn.problem || drawn.status !== 200) {
      const why = plain(drawn.problem ?? `The site answered ${drawn.status}.`).slice(0, 500);
      throw new HttpError(drawn.status === 504 ? 504 : 422, 'not-drawn', `The page cannot be drawn with these changes yet. ${why}`);
    }
    return { used: true, html: drawn.html };
  }

  return { routes: (router) => router.add('POST', '/preview/:c/:id/draw', route, { bodyBytes: () => MAX_BODY }), jobs, places };
}
