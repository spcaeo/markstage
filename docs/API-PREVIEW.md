# Markstage API: preview render

Part of the API contract (docs/API.md: its conventions, prefix and errors apply here). Split out of docs/API.md;
docs/SECURITY.md has its security model.

The editor's device frame and "Open preview" use one URL per entry. The preview runs the author's HTML and the
site's own scripts, so it lives on its **own origin** (`preview.origin`, e.g. `https://preview.example.com`,
served by a second listener on `preview.port`, default 18245). It must never be the CMS origin, where those scripts
could act with the viewer's session. It should be a sibling host of the CMS (same site), so the preview cookie
works inside the editor's frame.

| Route | Answer |
|---|---|
| `GET preview/:c/:id[?region=en-US]` (API, signed in; `locale=` is the same) | `{url}`: `https://preview.example.com/markstage/preview/<c>/<id>/` (plus `?region=` when given). Dev mode: `{url, devServer: true}`, the site's own dev server (`preview.devServer` + the entry's path). `region` is a locale code from the site config (any case): the preview opens that locale's copy (`/en-us/blog/x/`); none: the address as is. `404` when no preview is set up, `409` when the collection has no page URL, `422 {regions}` for an unknown region |
| `PUT preview/:c/:id/state` (API) | `{baseVersion, doc?, frontmatter?, source?, data?, changes?}` (an autosave's body) → `{ok}`. The editor's unsaved state for the preview only: kept in the server's database (so a state sent to any server process reaches the preview, docs/SCALING.md), never written as an autosave. The preview shows it (HMR refreshes the frame) until the entry changes, a later autosave replaces it, or `DELETE preview/:c/:id/state`. `409` stale `baseVersion`, `422` unsafe link, `403` without the right to edit the entry |
| `POST preview/:c/:id/draw` (API) | `{baseVersion, changes}` (a save's `changes` of a JSON entry) → `{used: true, html}`, the page drawn with the unsaved changes, in memory only; `{used: false}` when the site's route does not ask for it. See "The page with unsaved changes" below |
| `GET preview/:c/:id/shell` (API, signed in, any role) | The entry's last built page for the canvas (docs/CANVAS-FIDELITY.md "On a server"): `{html, sheets: [{path, text}], from: 'site'\|'draft', builtAt, path, frame, etag}`. `from`: the site's output (`verify.public`, else `verify.private`) or the draft's share-link build, whichever is newer. `sheets`: the page's `<link rel=stylesheet>` to `.css` files of the same build, in order, by site path (links to other hosts left out, nothing fetched). `etag` (also the `ETag` header): asked with `If-None-Match`, a repeat is `304`; `Cache-Control: no-store` (the editor keeps the last answers in memory, never the browser's disk). `404 not-built` when no build has the entry (or no `verify.public`), `404` unknown collection or entry, `409 no-url`, `413 too-large` (a page over 4 MB, never read; a stylesheet over 2 MB or past 8 MB is left out, and the page's links are read up to the first 64 distinct `.css` files) |
| `GET /markstage/shell-frame` (CMS origin, not under `/api`) | The empty frame the page's first `<head>` scripts run in: `Content-Security-Policy: sandbox allow-scripts; default-src 'none'; …; frame-ancestors 'self'`. It writes the document its parent sends it (`postMessage`) and nothing else |
| `GET /markstage/preview-auth?to=<path>` (CMS origin, not under `/api`) | Signed in: a page that posts a one-time ticket (60 s) and `to` to the preview origin in a form body, never in a URL. Else `401` "Sign in first". Framable only by the CMS itself |
| `POST /markstage/preview-enter` (preview origin) | `ticket`, `to` (form). With a fresh ticket, `Origin` must be the CMS: sets the HttpOnly preview cookie, bound to the CMS session (it ends with sign-out, revoke, timeout or a disabled user), `303` to the ticket's `to`. A repeat without a usable ticket (used, older than a minute; a browser re-posts the form when the frame reloads after a cold first page) but with a live preview cookie: `303` to `to` (the form's, a safe path, else `/`); `Origin: null` is accepted on this path. No cookie: `403` "This preview link has expired" with one link, "Open the preview again" (`preview-auth?to=`), and, when framed, `postMessage({markstage: 'preview-expired'})` to the CMS origin so the editor retries by itself. Any other `Origin`: `403`, the ticket untouched |
| `GET /markstage/preview/:c/:id/[?region=]` (preview origin) | Chooses that entry for this viewer, then `303` to its page path in that region (locale). No preview cookie: `303` to the CMS `preview-auth`. Unknown region: `400` |
| `GET /robots.txt` (preview origin; the CMS host the same) | `User-agent: *` / `Disallow: /`. Every answer on both hosts for a known host name, errors too, carries `X-Robots-Tag: noindex, nofollow`, in production as well |
| any other `/markstage/*` (preview origin) | `404`: Markstage's own addresses never reach the clone's dev server |
| anything else on the preview origin | Proxied to the site's dev server, with the HMR websocket. Pages are rendered with the viewer's own autosave of the chosen entry written into a private clone of the site, never the content repo. One viewer at a time per page load (serialized). Assets are not serialized. Answers carry `X-Robots-Tag: noindex`, `Cache-Control: no-store` and `frame-ancestors <CMS origin>`. Markstage cookies are removed before the request reaches site code |

- Live refresh: the editor keeps autosaving (`PUT .../autosave`). While this viewer has a page of that entry open, the
  server puts the new state in the clone, and the dev server's HMR refreshes the frame (about 1.4 s on the pilot site).
- Several people at once: the clone shows one person's state at a time, and each page load may change whose. The dev
  server tells every open page about every change, so the server reads those messages on their way: a page is told to
  load again only when what that person would see (the site's commit, their own state, the sample pages) has changed.
  When a message is held back and the site has a new commit, the page is told once to load again, so a stylesheet
  committed meanwhile reaches it too. Messages that come when the clone has not changed for 10 seconds pass, all but
  errors.
- Why a page failed is told only to the person whose page it was, also when its socket opens a moment later: the text of
  the error, without this server's folders.
- The HMR websocket ends when the right to it does: signed out, the account turned off, another role (looked at every
  second while the preview runs).
- The dev server runs on an odd loopback port from `preview.ports`, which is checked free. With `preview.warm`
  (the default when `origin` is set) it starts together with Markstage, is asked for the site's home page once
  (Astro compiles the shared layout then), and is kept running: the log says `Preview warm in N s`, and the first
  page a writer opens after a restart or a deploy of a new Markstage does not wait for it. The warm-up runs in the
  background; a page asked for meanwhile waits for it (the editor's canvas says "Preparing the preview…", opens the
  frame again once by itself after a minute, then offers Try again). With `warm: false` it starts on the first
  request (about 4 s warm, 40 s on a cold server with the first page's compile; the first time ever also copies
  the site's `node_modules`, 15 s) and stops after `preview.idleMinutes` (default 10) without use.
- An autosave with an unsafe link (`422`) shows a plain "cannot be previewed yet" page. If the dev server cannot
  start, the page shows the site's own error message.
- Config: `preview: { origin, port, ports: [18247, 18299], command: ["npx", "astro", "dev", "--host",
  "127.0.0.1", "--port", "{port}", "--ignore-lock"], idleMinutes, startSeconds, warm, settleFile, settleMs, env,
  devServer, dir }`. `--ignore-lock` keeps Astro 7 in the foreground. `settleFile`
  (`.astro/data-store.json`) is how the server knows the dev server has re-read a change.

### Device checks in the frame (the preview agent)

The device frame is on another origin, so the editor cannot read the page to run the responsive checks. Instead
the preview origin adds the **preview agent** to every HTML page it proxies. The agent measures the page in place
and talks to the editor by `postMessage`.

- **The script.** `GET /markstage/preview-agent.js` on the preview origin serves `<editorDir>/preview-agent.js`.
  The editor build must emit `src/device/agent.ts` there as one self-contained **classic** script (not a module),
  because the agent reads `document.currentScript`. If the file is missing, no tag is added, and the editor shows
  "The checks cannot reach this preview."
- **The tag.** It goes just before `</head>` (else `</body>`, else at the end):
  `<script src="/markstage/preview-agent.js" data-cms="https://cms.example.com [loopback aliases]" async></script>`.
  `data-cms` lists the CMS origins, space-separated. Pages that are compressed, not HTML, or over 16 MB pass through
  unchanged. Content-Length is fixed and the site's ETag is dropped. The dev server is asked for
  `Accept-Encoding: identity`.
- **Messages.** Every message is an object with a `markstage` key:

| Direction | Message | When |
|---|---|---|
| page → editor | `{markstage: 'ready'}` | the agent is listening: the page has rendered (again after each HMR reload). The page editor's canvas shows "Preparing the preview…" until the first one |
| page → editor | `{markstage: 'preview-expired'}` | not from the agent: the preview's own 403 page (preview-enter without a usable ticket or cookie) says the frame holds no page; the editor opens it again on a fresh preview URL once, then offers Try again |
| page → editor | `{markstage: 'rendered', path, width}` | the page has loaded, and again after each client-side navigation (`astro:page-load`); the editor measures on it |
| editor → page | `{markstage: 'measure', run?}` | the editor wants the checks (after `ready`, or after a resize); `run` is its own request number |
| page → editor | `{markstage: 'measured', run, result: Measured}` | the answer, `run` echoed: `{width, sideways, issues: [{id, kind: 'overflow'\|'image'\|'tap'\|'font', text, label}]}`. The agent first loads lazy images and waits for fonts (2.5 s at most) |
| editor → page | `{markstage: 'reveal', id}` | scroll to an issue's element and outline it |
| editor → page | `{markstage: 'mark', words}` / `{markstage: 'reveal-word', word}` | highlight the words a locale respells (the page answers `{markstage: 'marked', count}`) / scroll to the next one |

- **Origins, the agent's side.** It sends `ready` to each `data-cms` origin; the browser drops the ones that are not
  the parent's (one console line each). It answers only messages whose `source` is `window.parent` and whose
  `origin` is in `data-cms`, and replies to that origin. It does nothing when not framed. Source:
  `packages/editor/src/device/agent.ts`; `markstage build-editor` writes it into the editor build (`editorDir`), and
  `npm run build:agent -w packages/editor` builds it alone to `packages/editor/dist/preview-agent.js`.
- **Origins, the editor's side.** It accepts a message only when `event.source === frame.contentWindow` and
  `event.origin` is the preview origin (`new URL(previewUrl).origin`). It posts to the frame with that origin as
  `targetOrigin`, never `'*'`.
- Only the CMS can frame the preview (`frame-ancestors`), so no other page can talk to the agent.
- If the site sends its own CSP in dev, its `script-src` must allow `'self'`. Astro's dev server sends none.
- Proven in Chromium against the real site's `astro dev`, with the built agent. The CMS page frames the preview at
  390 px. The hand-off signs the frame in, and the page arrives with the tag. `ready` and `measured` (run echoed,
  width 390, real issues) reach the CMS page from the preview origin only. A message from the page itself, posing as the parent, gets no answer. A foreign origin
  cannot frame the preview.

### The page with unsaved changes

In the pages editor, text typed on the page shows as it is typed. Every other change in the panel (a tone, a variant, a
picture, a list, a section added, moved or deleted, an undo) is drawn by the site's own dev server, about half a second
after the last change, before anything is saved. The site's page route asks for it with one line, `draftOf()`:
docs/CONFIG.md "Panel changes on the page before a save".

`POST preview/:c/:id/draw` takes `{baseVersion, changes}`: the version the editor opened and the same `changes` a save
would send (docs/API.md "Save"). The draft lives as long as that one request. It is checked as the save is, handed to the
dev server, and dropped with the answer: nothing goes to the content repo, the preview's clone, git or the database, and
no address shows it. The page comes back in the answer, to the person who sent the changes, with `no-store`.

| Answer | When |
|---|---|
| `200 {used: true, html}` | the page as it would be |
| `200 {used: false}` | the route did not call `draftOf()` for this entry, or the site's `@markstage/astro` is older. The editor stops asking until the page is opened again |
| `401`, `403` | not signed in, no CSRF token or another site's `Origin`, or not allowed to edit this entry |
| `409 conflict` | `baseVersion` is not the file's version now |
| `409 superseded` | the same person sent a newer draft of this page while this one waited |
| `409 not-a-page`, `no-preview`, `no-url` | not a JSON entry; no `preview.origin` on this server; the collection has no page address, or the entry's is not a plain page of the site (one the preview origin would refuse, or with a `?` or `#`) |
| `422`, `423` | what a save would answer: the site's check, an unsafe link, code the role may not add, a locked section |
| `422 not-drawn` | the site's page failed with these changes (the reason, without the clone's folder) |
| `413 too-large` | over 2 MB of changes |
| `429 busy` | over 3 pages at once for one person, or 20 in all; or the dev server is still busy with 4 pages that were given up on. The editor asks again in a while |
| `503 unavailable`, `504 not-drawn` | the dev server does not answer, or took over 20 seconds |

- **How the draft reaches the route.** Markstage asks the dev server on its loopback port (`POST /__markstage/draw`),
  with a random key made each time that server is started. The draft travels with that one request in memory
  (`AsyncLocalStorage`), so a page drawn at the same moment for someone else has none of it. The address is refused on
  the preview origin, and a build does not have it.
- **Its turn.** A drawing has its place (the limits above) before its draft is checked, since the site's own check is a
  process of its own: one check at a time per person, 3 in all. A drawing that was overtaken, or whose asker has gone,
  is not checked or drawn, and its place is free at once. One the dev server has begun keeps its place until that server
  answers, also when nobody waits for it any more. The dev server draws 4 at most at once, and counts each until it has
  really ended; a page that never ends gives its place back 2 minutes after it was given up on.
- **Pictures.** A picture field (Astro's `image()`) is found as Astro finds it: next to the entry, or as an import of the
  site (an alias of `tsconfig.json` or Vite such as `~/assets/a.png`, `/src/assets/a.png`), or the address of a picture
  on another site. The file found must be a picture file of the site, by the folder's links too; its size and kind are
  read and nothing is run. For anything else the page shows a grey box, the same whatever is wrong with it, and the rest
  of the page is drawn. A picture the draft leaves alone is shown as it is saved.
- **The clone is borrowed.** A drawing shows its maker's state in the preview's clone for that moment. After it, the
  person whose preview was open has theirs shown there again, and no page is loaded again for it.
- **In `astro dev`** the same route is the dev API's own (this machine only, the `Origin` check): the page is drawn in
  the same process, no key and no second server.
- **In the frame.** The editor sends the page to the preview agent:

| Direction | Message | When |
|---|---|---|
| editor → page | `{markstage: 'page:wait', gone}` | the entry's sections changed and the page is to be drawn with them; `gone`: the page's sections that were taken out |
| page → editor | `{markstage: 'page:waiting'}` | a field was clicked while the page waits |
| editor → page | `{markstage: 'page:draw', id, html, base?}` | the page with unsaved changes; `base`: the page as the server draws it without them, with the first drawing |
| page → editor | `{markstage: 'page:drawn', id, ok, busy?, failed?, fields}` | shown (`fields`: what the page binds now), or not; `busy`: someone is typing on the page, it is sent again after; `failed`: it broke half-way, the editor loads the page again as saved |

- **What is swapped.** The agent compares the two pages' sections (`data-ms-section`). One that is the same is not
  touched, also when it moved; one with the same elements gets only the words and attributes that changed; any other is
  put in anew and its scripts run for it. The first section on the screen stays where it is. Anything outside the
  sections (the head, a menu) is drawn after the save, as before. What is in a `<noscript>` stays text.
- **After a swap** nothing on the page can be edited or picked until the editor's next `page:on`, which says what each
  field holds: `sections.0` may be another section now.
- **While sections move about.** A section added, moved or deleted in the editor gives the others new numbers before the
  page is drawn with them. Until then the page waits (`page:wait`): nothing new on it can be edited or picked, and a
  click on a field answers `page:waiting`, so the editor can say why. Text being typed there goes on, and the editor
  writes it to the section it is in; in a section that was taken out (`gone`) the typing ends. When no drawing comes (the
  site does not ask for it, a refusal, no connection, or nothing within 6 seconds) the page is let go with `page:on`, and
  what is typed or clicked on it goes to the right section too.
- **Typed in place** counts as shown, so its undo is drawn like any other change (Markdown too, which the page cannot
  put back by itself).
- **When it cannot be done** (a refusal, a page that fails, a server that does not answer, a page whose sections are not
  marked), the page stays as it is, with no message, and a save works as ever and draws the page again.
- Tests: `packages/server/test/preview-draw.test.mjs`, `packages/astro/test/draft-*.test.mjs` (a build with and without
  `draftOf` is the same, byte for byte), `packages/editor/test/draft-view.test.ts`,
  `packages/editor/test/page-swap.test.ts` and `packages/server/e2e/panel-on-page.e2e.mjs` (in a browser, both setups);
  two people at once: `packages/server/test/preview-two.test.mjs` and `packages/server/e2e/two-previews.e2e.mjs`.

### Section gallery, and "Edit this page" on the live site

`GET preview/gallery`, `GET preview/gallery/:c` (every section type and variation drawn alone through the preview),
`GET site/edit-button` and `GET site/entry-at?path=` (the live site's edit link, its cookie and the entry at an
address): docs/API-EDIT.md.
