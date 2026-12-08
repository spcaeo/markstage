// The editor in `astro dev`: its API answers a part of the routes (core's dev-routes.mjs, docs/API.md "Conventions"). A call
// to one that only the Markstage server answers would be a 404 in the browser console, so request() (api.ts) does not send
// it and fails it the way the dev API would (a 404, which every screen already handles). Only the dev API says it is one
// (`devApi: true` in its auth/me): a Markstage server that merely reports devMode (no sign-in) answers every route.
import { isServerOnly } from '@markstage/core/dev-routes';

let devApi = false;

/** What the dev API says to a call to a route it does not have. */
export const DEV_NO_ROUTE = 'Dev mode has no such route (sign-in, users and publishing come with the Markstage server).';

/** Called with every answer: remembers that the editor is served by the dev API. */
export function noteAnswer(path: string, ok: boolean, data: unknown): void {
  if (path === 'auth/me' && ok && (data as { devApi?: boolean } | null)?.devApi === true) devApi = true;
}

/** True when this call must not be sent: the dev API has no such route. */
export const heldBack = (path: string): boolean => devApi && isServerOnly(path);
