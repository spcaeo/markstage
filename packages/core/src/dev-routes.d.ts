/** One line of the list of API routes (dev-routes.mjs). */
export interface DevRoute {
  /** `dev`: `astro dev` answers it; `forward`: it hands it to a Markstage server on this machine; `server`: only the server */
  kind: 'dev' | 'forward' | 'server';
  /** the API path, with `:name` for a segment, a last `*` for the rest, `?key=value` for a query */
  route: string;
  methods?: string[];
}
export const ROUTES: DevRoute[];
/** The line of ROUTES that decides for an API path, or undefined for one that is in none. */
export function routeFor(path: string): DevRoute | undefined;
/** True when only the Markstage server answers this API path: `astro dev` has no such route. */
export function isServerOnly(path: string): boolean;
