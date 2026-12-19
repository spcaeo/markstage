// Draws a page from unsaved data, in memory (docs/API-PREVIEW.md "The page with unsaved changes"): the dev server is
// asked for the page's own address, by a request made here and answered here, with the draft in that request's
// AsyncLocalStorage (draft-store.mjs). The site's route picks it up with draftOf() (draft.mjs). The answer goes to
// whoever asked for the drawing and to nobody else; no address shows a draft, so no visitor, cache or other tab can.
//
// Used by the dev API (api-draw.mjs) and, in the Markstage server's preview, by the one address that server calls
// (drawPlugin): POST /__markstage/draw on the dev server's loopback port, with the key it started the dev server with.
import crypto from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { isPagePath } from '@markstage/core/page-path';
import { draftStorage } from './draft-store.mjs';

export const DRAW_PATH = '/__markstage/draw';
export const KEY_HEADER = 'x-markstage-draw-key';
/** A drawing that takes longer is given up on, and its draft is dropped. */
export const DRAW_MS = 20_000;
/** Pages being drawn at once in this dev server. One that was given up on goes on being drawn, so it keeps its place. */
const MAX_DRAWINGS = 4;
/** A page that never ends (it waits for something that does not come) gives its place back after this all the same. */
const HELD_MS = 120_000;
const MAX_HTML = 16 * 1024 * 1024;
const MAX_BODY = 8 * 1024 * 1024;
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/;

let drawing = 0;
/** A place for one drawing: the function that gives it back (once), or null when all are taken. */
export function takePlace() {
  if (drawing >= MAX_DRAWINGS) return null;
  drawing++;
  let held = true;
  return () => {
    if (held) drawing--;
    held = false;
  };
}

/** Finds the file a name stands for as an import in the site does (Vite's and tsconfig's aliases, "/src/…"); null: none. */
export const resolverOf = (server) => async (name, importer) => (await (server.environments?.ssr ?? server).pluginContainer.resolveId(name, importer))?.id ?? null;

/**
 * Ask the dev server (`handle`: its connect stack; `root`: its site's folder) for `path` with the draft in place. The
 * caller has checked `path` (isPagePath): this request passes no other filter. Resolves to {status, html,
 * used, problem}: `used` false when the route has no draftOf() for this entry; `problem` when the data does not fit
 * the schema or the page did not draw. Never rejects. `resolve`: resolverOf(the dev server). `ended()`: the page is no
 * longer being drawn, which may be long after the answer (or HELD_MS after it: that cannot be known of every page).
 */
export function drawPage({ handle, root, resolve: resolveName, socket, host, path, collection, id, data, timeoutMs = DRAW_MS, heldMs = HELD_MS, ended = () => {} }) {
  const draft = { collection, id, data, root, resolve: resolveName, used: false, problem: null };
  return new Promise((resolve) => {
    let held = null;
    const over = () => {
      clearTimeout(held);
      ended();
    };
    const req = new IncomingMessage(socket);
    Object.assign(req, { method: 'GET', url: path, headers: { host, accept: 'text/html' } });
    req.push(null);
    const res = new ServerResponse(req);
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (status, problem = null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      // whatever of the page still runs finds no draft from here on
      draft.data = undefined;
      const sent = chunks.splice(0);
      const html = problem ? '' : Buffer.concat(sent).toString('utf8');
      resolve({ status, html, used: draft.used, problem: draft.problem ?? problem });
      held = setTimeout(ended, heldMs);
      held.unref();
      res.emit('close');
    };
    const timer = setTimeout(() => finish(504, 'The page took too long to draw.'), timeoutMs);
    const take = (chunk, encoding) => {
      if (done || chunk === undefined || chunk === null) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8') : Buffer.from(chunk);
      size += buf.length;
      if (size > MAX_HTML) return finish(413, 'The page is too large to draw.');
      chunks.push(buf);
    };
    const callback = (args) => args.find((a) => typeof a === 'function')?.();
    // the answer is kept here instead of going out on a socket
    res.writeHead = (status) => {
      res.statusCode = status;
      return res;
    };
    res.write = (chunk, ...args) => {
      take(chunk, args[0]);
      callback(args);
      return !done;
    };
    res.end = (...args) => {
      if (typeof args[0] !== 'function') take(args[0], args[1]);
      callback(args);
      finish(res.statusCode);
      over();
      return res;
    };
    draftStorage().run(draft, () => {
      try {
        handle(req, res, (e) => (finish(e ? 500 : 404, e ? String(e.message ?? e) : 'No such page.'), over()));
      } catch (e) {
        finish(500, String(e?.message ?? e));
        over();
      }
    });
  });
}

/**
 * An error while a draft is drawn is the editor's to hear about, not every open tab's: the dev server would put its
 * red error screen over them, the editor's canvas too.
 */
export function quietDrafts(server) {
  const hot = server.environments?.client?.hot ?? server.ws;
  const send = hot?.send;
  if (!send) return;
  hot.send = function (...args) {
    const draft = args[0]?.type === 'error' ? draftStorage().getStore() : null;
    if (!draft) return send.apply(this, args);
    draft.problem ??= String(args[0].err?.message ?? 'The page did not draw.');
  };
}

const same = (a, b) => {
  const [x, y] = [a, b].map((s) => crypto.createHash('sha256').update(String(s)).digest());
  return crypto.timingSafeEqual(x, y);
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) return reject(new Error('too large'));
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

/** The connect handler of DRAW_PATH for one dev server; anything without the key is told there is nothing here. */
export function drawHandler(server, key) {
  return async (req, res, next) => {
    if (req.url !== DRAW_PATH) return next();
    const answer = (status, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST' || !LOOPBACK.test(req.socket?.remoteAddress ?? '') || !same(req.headers[KEY_HEADER] ?? '', key)) return answer(404, { error: 'not-found' });
    let body;
    try {
      body = await readBody(req);
    } catch {
      return answer(400, { error: 'bad-request' });
    }
    if (!isPagePath(body?.path)) return answer(400, { error: 'bad-request' });
    const { path, collection, id, data } = body;
    const ended = takePlace();
    if (!ended) return answer(429, { error: 'busy' });
    answer(200, await drawPage({ handle: server.middlewares, root: server.config.root, resolve: resolverOf(server), ended, socket: req.socket, host: req.headers.host, path, collection, id, data }));
  };
}

/** The Vite plugin of the server's preview (index.mjs): DRAW_PATH in front of everything else. */
export function drawPlugin(key) {
  return {
    name: 'markstage-draw',
    configureServer(server) {
      quietDrafts(server);
      return () => void server.middlewares.stack.unshift({ route: '', handle: drawHandler(server, key) });
    },
  };
}
