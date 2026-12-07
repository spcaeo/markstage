// Server side: the addresses the calls to action need, built once from the site's settings.
import { LOCALES } from '../../site/site.mjs';
import { localize } from '../../lib/paths';
import type { Settings } from '../../lib/schema/settings';

/** The page a visitor leaves a message on, and the page that thanks them. */
export const THANKS_PATH = '/thank-you/';
export const FORM_ENDPOINT = '/markstage/forms/contact';

/** The contact path with the service the call to action names (`?service=`), written for the root copy. */
export function contactHref(site: Settings, service?: string): string {
  const base = site.booking.contactPath;
  return service ? `${base}?service=${encodeURIComponent(service)}` : base;
}

/** Every copy's address of the contact page and the thank-you page, space separated, for the browser code. */
export function quietPaths(site: Settings): string {
  return LOCALES.flatMap((l) => [localize(site.booking.contactPath, l.code), localize(THANKS_PATH, l.code)]).join(' ');
}
