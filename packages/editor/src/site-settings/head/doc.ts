// The head kit's settings as the editor holds them (docs/HEAD-KIT.md "The settings screens and API"): the server's
// GET / PUT head, the settings one part draws, and the save that every part shares (Undo, a stale version, the
// server's plain-word refusals). Search & AI, Tracking and Footer each change their own keys and keep every other key of the
// file as it was, so one part never undoes the other.
import { request } from '../../api';
import type { ScreenCtx } from '../../host';
import { type Tracker, isStale } from './check';
import type { FooterMeta } from './footer-draft';

export interface FeedRow {
  id: string;
  title: string;
  description: string;
  path: string;
  collections: string[];
  limit: number;
}
export type Raw = Record<string, unknown>;
/** The organization settings as the server reads them (core's readOrganization), every part present. */
export interface OrgSettings {
  name: string;
  legalName: string;
  logo: string;
  image?: string;
  description: string;
  slogan?: string;
  email: string;
  phone: string;
  /** the street as text, or the parts of an address */
  address: string | Record<string, string>;
  country: string;
  foundingYear: number | null;
  numberOfEmployees?: number | string | null;
  founder?: string[];
  areaServed?: string[];
  sameAs: string[];
  contactPoint?: { contactType: string; telephone?: string; email?: string; url?: string; areaServed: string[]; availableLanguage: string[] }[];
  location?: { name?: string; address: Record<string, string>; telephone?: string }[];
  hasOfferCatalog?: { name?: string; items: { name: string; description?: string; url?: string; type?: string; price?: string; priceCurrency?: string }[] } | null;
}
export interface HeadDoc {
  enabled: boolean;
  canEdit: boolean;
  file?: string;
  version?: string | null;
  /** the file's own JSON, or null while there is none */
  settings?: Raw | null;
  /** the settings with every default filled in */
  head?: {
    markdown: { pages: boolean; okf: boolean; llms: boolean; skip: string[] };
    feeds: FeedRow[];
    organization: OrgSettings;
    social: { siteName: string; locale: string; twitterCard: string; twitterSite: string; image: string; imageAlt: string; icons: { favicon: string; appleTouchIcon: string }; iconUrls?: string };
    sitemap: { enabled: boolean; images: boolean };
    robots: { enabled: boolean; blockAi: string[]; disallow: string[] };
    /** the tools' IDs, gtmLoad and the Ads conversion's label (text), and its pages (adsPages, a list) */
    tracking: Record<string, string | string[]>;
    /** the footer parts (builtWith…): each one's switch and words, and `translations` by locale code */
    footer?: Record<string, unknown>;
  };
  issues?: { path: string; message: string }[];
  collections?: { id: string; label: string }[];
  /** what the file's `feeds` asks for: 'auto' (missing or []), 'off' (false) or 'own' (a list) */
  feedMode?: 'auto' | 'off' | 'own';
  /** the automatic feed of the site's dated collections (none when it has none): what 'auto' makes */
  autoFeeds?: FeedRow[];
  trackers?: Tracker[];
  gtmLoads?: string[];
  /** the Social part's words per field, and the card shapes */
  social?: { fields: Record<string, { label: string; hint: string; example: string }>; cards: string[] };
  /** the AI crawlers robots.txt can keep out */
  crawlers?: { id: string; agent: string; by: string; what: string }[];
  /** the Organization part's words per field */
  organization?: { fields: Record<string, { label: string; hint: string; example: string }> };
  /** the Footer part's words per part and field, their defaults and the site's locales */
  footer?: FooterMeta;
}

export const loadHead = () => request<HeadDoc>('head');

interface Saved {
  ok: boolean;
  version: string | null;
  commit: string | null;
  job: string | null;
}

/**
 * Save `settings` over `doc` (its version is the one this page was loaded with). The toast has Undo, which puts the
 * file back as it was. Returns the new version, or throws the server's refusal.
 */
export async function saveHead(doc: HeadDoc, settings: Raw, ctx: ScreenCtx, said: string, onUndone: () => void): Promise<string | null> {
  const before = doc.settings ?? {};
  const r = await request<Saved>('head', { method: 'PUT', body: JSON.stringify({ version: doc.version ?? null, settings }) });
  const done = r.version ?? doc.version ?? null;
  ctx.toast(said, 'ok', {
    action: {
      label: 'Undo',
      run: () =>
        void request<Saved>('head', { method: 'PUT', body: JSON.stringify({ version: done, settings: before }) }).then(
          () => (ctx.toast('Undone: the settings are as they were.', 'ok'), onUndone()),
          (err) => ctx.toast(isStale(err) ? 'Someone else changed these settings; reload to see theirs.' : `Not undone: ${(err as Error).message}`, 'error'),
        ),
    },
  });
  return done;
}
