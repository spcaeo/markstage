// In `astro dev` the editor does not send a call that only the Markstage server answers (it would be a 404 in the browser
// console): request() in src/api.ts asks src/dev-guard.ts, which asks core's dev-routes list. A server that merely reports
// devMode (no sign-in) answers every route, so nothing is held back for it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heldBack, noteAnswer } from '../src/dev-guard.ts';

test('nothing is held back until auth/me says the dev API answers; then only the server-only routes are', () => {
  for (const p of ['ai/suggest', 'site/health', 'users', 'index']) assert.equal(heldBack(p), false, `${p}: not known to be dev yet`);
  // a server in no-sign-in mode reports devMode too, but is not the dev API
  noteAnswer('auth/me', true, { user: { id: 'u' }, devMode: true });
  assert.equal(heldBack('ai/suggest'), false);
  noteAnswer('auth/me', false, { devApi: true });
  noteAnswer('index', true, { devApi: true });
  assert.equal(heldBack('ai/suggest'), false, 'only a good auth/me answer counts');
  noteAnswer('auth/me', true, { user: { id: 'u_dev' }, devMode: true, devApi: true });
  for (const p of ['ai/suggest', 'site/health', 'users', 'media/index', 'collections/posts/entries/hello/duplicate', 'auth/login']) assert.equal(heldBack(p), true, p);
  for (const p of ['index', 'ai', 'collections/posts/schema', 'collections/posts/entries?page=2', 'users?brief=1', 'media', 'auth/me', 'links/map', 'site/undo']) assert.equal(heldBack(p), false, p);
});
