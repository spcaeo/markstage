// The `social` part of the head settings: what every share card and every page's head takes from the site when a page
// says nothing itself (docs/HEAD-KIT.md "Social"): the site's name, its page language, the Twitter card shape, the
// site's @handle, the default share picture and the site's icons. Pure; head.mjs's readHead() calls readSocial().

export const SOCIAL_DEFAULTS = Object.freeze({
  siteName: '',
  locale: '',
  twitterCard: 'summary_large_image',
  twitterSite: '',
  image: '',
  imageAlt: '',
  icons: Object.freeze({ favicon: '', appleTouchIcon: '' }),
  iconUrls: 'absolute',
});

export const TWITTER_CARDS = Object.freeze(['summary_large_image', 'summary']);
/** How the icon links are written: a full address (the default) or a site path (right on a preview or staging host). */
export const ICON_URLS = Object.freeze(['absolute', 'relative']);

/** The social keys with their words for the editor: label, hint and an example. */
export const SOCIAL_FIELDS = Object.freeze({
  siteName: { label: 'Site name', example: 'Example Co', hint: 'Shown as the site’s name on a shared link. Empty: the name in markstage.config is used.' },
  locale: { label: 'Page language', example: 'en-US', hint: 'The language and country of your pages, such as en-US or fr-CA. It sets the page’s lang and the language of a shared link.' },
  twitterSite: { label: 'X (Twitter) handle', example: '@exampleco', hint: 'The site’s account on X. Leave it empty if you have none.' },
  image: { label: 'Default share picture', example: '/share.png', hint: 'The picture shown on a shared link when a page has none of its own. A path on your site starting with /, or a full address. 1200 × 630 pixels works best.' },
  imageAlt: { label: 'Default share picture description', example: 'The Example Co logo on a lime background', hint: 'What the share picture shows, in a few words, for people who cannot see it. Empty: the page’s title is used.' },
  favicon: { label: 'Site icon', example: '/favicon.svg', hint: 'The small icon in a browser tab. A path starting with / or a full address.' },
  appleTouchIcon: { label: 'Phone home-screen icon', example: '/apple-touch-icon.png', hint: 'The icon when someone adds the site to a phone’s home screen (180 × 180 pixels).' },
});

const LOCALE = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,2}$/;
const HANDLE = /^@?[A-Za-z0-9_]{1,15}$/;
const SITE_PATH = /^\/(?!\/)[^\s]*$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A path on the site (starts with one /) or a full http(s) address. */
export function isAddress(v) {
  if (typeof v !== 'string' || v.length > 500) return false;
  if (SITE_PATH.test(v)) return true;
  try {
    return /^https?:$/.test(new URL(v).protocol) && !/\s/.test(v);
  } catch {
    return false;
  }
}

/** `raw` (the file's `social`) checked into `social` (a copy of the defaults, updated); problems go to `bad(path, message)`. */
export function readSocial(raw, social, bad) {
  if (raw === undefined) return;
  if (!isObj(raw)) return bad('social', 'social must be an object.');
  const known = Object.keys(SOCIAL_DEFAULTS);
  for (const k of Object.keys(raw)) if (!known.includes(k)) bad(`social.${k}`, `“${k}” is not a social setting (${known.join(', ')}).`);
  const text = (k, max = 100) => {
    if (raw[k] === undefined || raw[k] === null) return null;
    if (typeof raw[k] !== 'string') return void bad(`social.${k}`, `${SOCIAL_FIELDS[k]?.label ?? k} must be text.`);
    const v = raw[k].trim();
    if (v.length > max) return void bad(`social.${k}`, `${SOCIAL_FIELDS[k]?.label ?? k} is longer than ${max} characters.`);
    return v;
  };
  const siteName = text('siteName');
  if (siteName) social.siteName = siteName;
  const locale = text('locale', 20);
  if (locale) {
    if (LOCALE.test(locale)) social.locale = locale;
    else bad('social.locale', `“${locale}” is not a language such as en-US or fr-CA.`);
  }
  if (raw.twitterCard !== undefined) {
    if (TWITTER_CARDS.includes(raw.twitterCard)) social.twitterCard = raw.twitterCard;
    else bad('social.twitterCard', `twitterCard is one of ${TWITTER_CARDS.join(', ')} (summary_large_image shows a big picture).`);
  }
  const handle = text('twitterSite', 30);
  if (handle) {
    if (HANDLE.test(handle)) social.twitterSite = handle.startsWith('@') ? handle : `@${handle}`;
    else bad('social.twitterSite', `“${handle}” is not an X handle such as @exampleco (letters, digits and _, at most 15).`);
  }
  if (raw.iconUrls !== undefined) {
    if (ICON_URLS.includes(raw.iconUrls)) social.iconUrls = raw.iconUrls;
    else bad('social.iconUrls', `iconUrls is absolute or relative (relative writes the icon links as site paths, so a preview or staging host serves its own icons).`);
  }
  const address = (value, path, label) => {
    if (typeof value === 'string' && !value.trim()) return '';
    if (isAddress(value?.trim?.())) return value.trim();
    bad(path, `${label} must be a path on your site that starts with / or a full address that starts with https:// (got ${JSON.stringify(value)}).`);
    return '';
  };
  if (raw.image !== undefined && raw.image !== null) social.image = address(raw.image, 'social.image', 'The default share picture');
  const imageAlt = text('imageAlt', 200);
  if (imageAlt) social.imageAlt = imageAlt;
  if (raw.icons !== undefined) {
    if (!isObj(raw.icons)) bad('social.icons', 'icons must be an object (favicon, appleTouchIcon).');
    else {
      for (const k of Object.keys(raw.icons)) if (!(k in SOCIAL_DEFAULTS.icons)) bad(`social.icons.${k}`, `“${k}” is not an icon here (favicon, appleTouchIcon).`);
      for (const k of Object.keys(SOCIAL_DEFAULTS.icons)) if (raw.icons[k] !== undefined && raw.icons[k] !== null) social.icons[k] = address(raw.icons[k], `social.icons.${k}`, SOCIAL_FIELDS[k].label);
    }
  }
}
