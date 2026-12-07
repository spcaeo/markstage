// Which call-to-action words a page shows. The words come from three places, the most specific first: the page's or
// post's own `cta` field, then its topic's, then the site's (src/content/settings/site.json). A field a page leaves
// out falls back one step at a time, so a post that only sets its sticky text still gets its topic's closing card.
import type { Settings } from '../../lib/schema/settings';

export interface PageCta {
  sticky: { text: string; button: string; service?: string; hidden?: boolean };
  /** false: no exit popup on this page */
  exit: false | { kicker: string; heading: string; lead: string; note: string };
  closing: { heading: string; text: string; button: string };
}
type Own = {
  sticky?: Partial<PageCta['sticky']>;
  exit?: false | { heading?: string; lead?: string };
  closing?: Partial<PageCta['closing']>;
};

/** A copy of `o` without the keys that hold nothing, so a blank field in an entry never hides a lower layer's words. */
function filled<T extends object>(o: T | undefined): Partial<T> {
  return Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '')) as Partial<T>;
}

/**
 * `layers` run from the most specific to the least: `resolveCta(site, page.cta, topic.cta)`. Any layer may be missing.
 * Each part is the site's words with the layers laid over them, the most specific on top. An `exit: false` turns the
 * popup off unless a more specific layer turns it on again with words of its own.
 */
export function resolveCta(site: Settings, ...layers: (Own | undefined)[]): PageCta {
  const own = layers.filter((l): l is Own => !!l).reverse(); // least specific first, so the later ones win
  let exit: PageCta['exit'] = { ...site.cta.exit };
  for (const layer of own) {
    if (layer.exit === false) exit = false;
    else if (layer.exit) exit = { ...(exit || site.cta.exit), ...filled(layer.exit) };
  }
  return {
    sticky: own.reduce<PageCta['sticky']>((acc, l) => ({ ...acc, ...filled(l.sticky) }), { ...site.cta.sticky }),
    exit,
    closing: own.reduce<PageCta['closing']>((acc, l) => ({ ...acc, ...filled(l.closing) }), { ...site.cta.closing }),
  };
}
