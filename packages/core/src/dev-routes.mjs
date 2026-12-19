// Which API routes `astro dev` answers (docs/API.md "Dev mode"). The editor makes the same calls in dev as on the server;
// the dev API (packages/astro/src/api*.mjs) has a part of them. A call the dev API does not answer would come back as a
// 404 in the browser console, so the editor does not send it (`isServerOnly`, packages/editor/src/api.ts) and the screen
// shows its own "needs the Markstage server" words.
//
// One ordered list; the first line a path matches decides. A path is written like the API's: segments split by "/", `:name`
// stands for any one segment, a last `*` for the rest, and `?key=value` asks for that query. Three kinds:
//   dev      the dev API answers it (the astro test sends each one and refuses a "no such route")
//   forward  the dev API hands it to a Markstage server when MARKSTAGE_DEV_SERVER is set (api-forward.mjs)
//   server   only the Markstage server answers it; the editor does not send it in dev
// packages/astro/test/dev-routes.test.mjs reads every call the editor makes and fails for one that is in no line: a new
// call must be put here, as `dev` (and built in the dev API) or as `server`, on purpose.

/** @type {{kind: 'dev'|'forward'|'server', route: string, methods?: string[]}[]} */
export const ROUTES = [
  // answered in dev
  { kind: 'dev', route: 'auth/me', methods: ['GET'] },
  { kind: 'dev', route: 'env', methods: ['GET'] },
  { kind: 'dev', route: 'index', methods: ['GET'] },
  { kind: 'dev', route: 'ai', methods: ['GET'] },
  { kind: 'dev', route: 'stock', methods: ['GET'] },
  { kind: 'dev', route: 'users?brief=1', methods: ['GET'] },
  { kind: 'server', route: 'preview/gallery' },
  { kind: 'server', route: 'preview/gallery/*' },
  { kind: 'dev', route: 'preview/:c/:id', methods: ['GET'] },
  { kind: 'dev', route: 'preview/:c/:id/draw', methods: ['POST'] },
  { kind: 'dev', route: 'collections', methods: ['GET'] },
  { kind: 'dev', route: 'collections/:c/schema', methods: ['GET'] },
  { kind: 'dev', route: 'collections/:c/import', methods: ['POST'] },
  { kind: 'dev', route: 'collections/:c/entries', methods: ['GET', 'POST'] },
  { kind: 'dev', route: 'collections/:c/entries/:id', methods: ['GET', 'PUT'] },
  { kind: 'dev', route: 'collections/:c/entries/:id/source', methods: ['GET', 'PUT'] },
  { kind: 'dev', route: 'collections/:c/entries/:id/page-checks', methods: ['GET'] },
  { kind: 'dev', route: 'authors', methods: ['GET', 'POST'] },
  { kind: 'dev', route: 'authors/:slug', methods: ['GET', 'PUT', 'DELETE'] },
  { kind: 'dev', route: 'authors/:slug/rename', methods: ['POST'] },
  // the media routes the dev API has come after the ones it lacks (media/index is not a file called "index")
  { kind: 'server', route: 'media/index' },
  { kind: 'server', route: 'media/delete' },
  { kind: 'server', route: 'media/import/*' },
  { kind: 'server', route: 'media/:id/replace' },
  { kind: 'dev', route: 'media', methods: ['GET', 'POST'] },
  { kind: 'dev', route: 'media/:id', methods: ['GET', 'PATCH', 'DELETE'] },
  { kind: 'dev', route: 'media/:id/file', methods: ['GET'] },
  // handed to a server on this machine when MARKSTAGE_DEV_SERVER names one
  { kind: 'forward', route: 'links/*' },
  { kind: 'forward', route: 'topics' },
  { kind: 'forward', route: 'topics/*' },
  { kind: 'forward', route: 'site/undo' },
  // only the Markstage server: people, sign-in, publishing, the history, the Library, the translations and the rest
  { kind: 'server', route: 'preview/:c/:id/shell' },
  { kind: 'server', route: 'collections/:c/entries/:id/*' },
  { kind: 'server', route: 'collections/:c/*' },
  { kind: 'server', route: 'auth/*' },
  ...['users', 'roles', 'site', 'library', 'releases', 'share-links', 'translate', 'translations', 'inbox', 'jobs', 'notices', 'trash', 'import', 'snippets', 'me', 'design'].flatMap((p) => [
    { kind: 'server', route: p },
    { kind: 'server', route: `${p}/*` },
  ]),
  ...['env', 'stock', 'ai'].map((p) => ({ kind: 'server', route: `${p}/*` })),
  ...['head', 'checks', 'audit', 'presence', 'mcp'].map((route) => ({ kind: 'server', route })),
];

const split = (s) => s.split('/').filter(Boolean);

/** Does `route` (a line of ROUTES) match `path` (the API path the editor calls, with or without its query)? */
function matches(route, path) {
  const [rp, rq] = route.split('?');
  const [pp, pq] = path.split('?');
  const want = split(rp);
  const got = split(pp);
  const star = want.at(-1) === '*';
  if (star ? got.length < want.length : got.length !== want.length) return false;
  for (let i = 0; i < want.length - (star ? 1 : 0); i++) if (want[i] !== got[i] && !want[i].startsWith(':')) return false;
  if (rq === undefined) return true;
  return new URLSearchParams(pq ?? '').get(rq.split('=')[0]) === rq.split('=')[1];
}

/** The line of ROUTES that decides for an API path ("collections/posts/entries/hello", "users?brief=1"), or undefined. */
export const routeFor = (path) => ROUTES.find((r) => matches(r.route, String(path).replace(/^\/+/, '')));

/** True when only the Markstage server answers this API path: `astro dev` has no such route. */
export const isServerOnly = (path) => routeFor(path)?.kind === 'server';
