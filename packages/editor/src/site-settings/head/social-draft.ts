// The Social part's draft: the file's `social` as flat text fields, and back to only what is set (no DOM: tested alone).
import type { HeadDoc, Raw } from './doc';

export interface SocialDraft {
  siteName: string;
  locale: string;
  twitterCard: string;
  twitterSite: string;
  image: string;
  imageAlt: string;
  favicon: string;
  appleTouchIcon: string;
  /** "relative" writes the icon links as site paths; set in the file (no field here), kept when the form saves */
  iconUrls?: string;
}

export const socialDraftOf = (doc: HeadDoc): SocialDraft => {
  const s = doc.head!.social;
  return { siteName: s.siteName, locale: s.locale, twitterCard: s.twitterCard, twitterSite: s.twitterSite, image: s.image, imageAlt: s.imageAlt ?? '', favicon: s.icons.favicon, appleTouchIcon: s.icons.appleTouchIcon, iconUrls: s.iconUrls };
};

/** The file's `social` for a draft: only what is set (the card shape only when it is not the usual one); null when nothing is. */
export function socialRaw(d: SocialDraft): Raw | null {
  const out: Raw = {};
  const put = (k: string, v: string) => v.trim() && (out[k] = v.trim());
  put('siteName', d.siteName);
  put('locale', d.locale);
  if (d.twitterCard !== 'summary_large_image') out.twitterCard = d.twitterCard;
  // the handle is kept with its @, as the build writes it
  put('twitterSite', /^[A-Za-z0-9_]+$/.test(d.twitterSite.trim()) ? `@${d.twitterSite.trim()}` : d.twitterSite);
  put('image', d.image);
  put('imageAlt', d.imageAlt);
  const icons: Raw = {};
  if (d.favicon.trim()) icons.favicon = d.favicon.trim();
  if (d.appleTouchIcon.trim()) icons.appleTouchIcon = d.appleTouchIcon.trim();
  if (Object.keys(icons).length) out.icons = icons;
  if (d.iconUrls === 'relative') out.iconUrls = 'relative';
  return Object.keys(out).length ? out : null;
}
