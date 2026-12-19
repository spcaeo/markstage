// The dev API's `POST preview/:c/:id/draw` (docs/API-PREVIEW.md "The page with unsaved changes"): the page of a JSON
// entry as it would be with the pages editor's unsaved changes, drawn by this dev server in memory. The changes go
// through the same checks as a save (api-json.mjs changedText); nothing is written.
import { isPagePath } from '@markstage/core/page-path';
import { changedText } from './api-json.mjs';
import { urlOf } from './config.mjs';
import { readFile } from './content.mjs';
import { drawPage, takePlace } from './draft-draw.mjs';

/** {used, html}: `used` false (and no html) when the page's route does not show unsaved changes (draftOf). */
export async function drawRoute(ctx) {
  const { c, id, file, req, cfg, handle, resolve, body, HttpError, readFrontmatter } = ctx;
  if (!handle) throw new HttpError(409, 'no-preview', 'This dev server draws no pages.');
  if (c.format !== 'json') throw new HttpError(409, 'not-a-page', 'Only pages made of fields are drawn with unsaved changes.');
  if (!Array.isArray(body.changes)) throw new HttpError(400, 'bad-request', 'Send the unsaved changes as a list of `changes`.');
  // the address the page has now, as saved: a page of the site, never the dev server's own (or this API's)
  const path = urlOf(c, readFile(c, file, readFrontmatter));
  if (!path || !isPagePath(path) || `${path}/`.startsWith(`${cfg.basePath}/`)) throw new HttpError(409, 'no-page', 'This page has no address it can be drawn at.');
  // kept until the page is no longer being drawn, also when the editor, or this route, has given it up
  const ended = takePlace();
  if (!ended) throw new HttpError(429, 'busy', 'The page is still being drawn. Try again in a moment.');
  let data;
  try {
    data = JSON.parse((await changedText(ctx, file, body.baseVersion, body.changes, null)).text);
  } catch (e) {
    ended();
    throw e;
  }
  const r = await drawPage({ handle, root: cfg.root, resolve, ended, socket: req.socket, host: req.headers.host, path, collection: c.id, id, data });
  // one that broke before it got to ask is not a route that does not ask
  if (!r.used && !r.problem && r.status < 500) return { used: false };
  if (r.problem || r.status !== 200) throw new HttpError(r.status === 504 ? 504 : 422, 'not-drawn', `The page cannot be drawn with these changes yet. ${r.problem ?? `The site answered ${r.status}.`}`);
  return { used: true, html: r.html };
}
