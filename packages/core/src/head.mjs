// What a site puts in every page's head and next to its pages, set by its owner in the editor (Site settings → Search &
// AI, Tracking) and kept as one JSON file in the content repo (`head.file` in markstage.config, docs/HEAD-KIT.md):
//   markdown  a Markdown copy of every page for AI tools (/<path>.md, the home page /index.md), the OKF bundle
//             (/okf/index.md and one file per page) and llms.txt / llms-full.txt, each with its <link> in the head
//   feeds     RSS feeds of collections (/rss.xml), each with its <link> in the head: automatic for the dated
//             collections unless the settings say false or list their own (head-feeds.mjs)
//   social    the site-wide defaults of a page's head: site name, page language, Twitter card, @handle, share picture, icons
//   organization  who the site belongs to (name, logo, contacts, profile links), for the structured data of every page
//   sitemap   /sitemap.xml, from the pages the kit already knows are indexable, and robots.txt with the AI crawlers kept out
//   tracking  analytics tags by ID only (Google Tag Manager, Google Analytics 4, Ahrefs, Skald, Plausible); the build
//             writes the one loader script itself, so no pasted code runs
//   footer    the ready-made footer parts (<BuiltWith />, <ReadAs />): each one's switch and its words, per locale
// Pure: the site's build, the server's settings API and the editor all read the file through readHead(), so the three
// agree on what is allowed. Nothing here touches the disk.

import { ROBOTS_DEFAULTS, SITEMAP_DEFAULTS, readRobots, readSitemap } from './head-crawl.mjs';
import { ORG_DEFAULTS, orgDefaults, readOrganization } from './head-org.mjs';
import { SOCIAL_DEFAULTS, readSocial } from './head-social.mjs';
import { FOOTER_DEFAULTS, footerDefaults, readFooter } from './head-footer.mjs';
import { feedModeOf } from './head-feeds.mjs';
export { AUTO_FEED, autoFeeds, feedModeOf, feedsOf, isDated } from './head-feeds.mjs';
export { AI_CRAWLERS, robotsText } from './head-crawl.mjs';
export { ORG_DEFAULTS, ORG_FIELDS } from './head-org.mjs';
export { SOCIAL_DEFAULTS, SOCIAL_FIELDS, TWITTER_CARDS } from './head-social.mjs';
export { FOOTER_DEFAULTS, FOOTER_FIELDS, FOOTER_PARTS, PROJECT_URL, footerWords } from './head-footer.mjs';

export const HEAD_DEFAULTS = Object.freeze({
  markdown: { pages: true, okf: true, llms: true, skip: [] },
  feeds: [],
  social: SOCIAL_DEFAULTS,
  organization: ORG_DEFAULTS,
  sitemap: SITEMAP_DEFAULTS,
  robots: ROBOTS_DEFAULTS,
  tracking: { gtm: '', ga4: '', ads: '', ahrefs: '', skald: '', plausible: '', gtmLoad: 'first-interaction', adsLabel: '', adsPages: [] },
  footer: FOOTER_DEFAULTS,
});

/** The tracking tools, the shape of their ID, and words for the editor (label, hint, example). */
export const TRACKERS = Object.freeze({
  gtm: { label: 'Google Tag Manager', pattern: /^GTM-[A-Z0-9]{4,12}$/, example: 'GTM-ABC1234', hint: 'The container ID from tagmanager.google.com, starting with GTM-. Google Analytics and other tags you add inside it load with it.' },
  ga4: { label: 'Google Analytics 4', pattern: /^G-[A-Z0-9]{4,15}$/, example: 'G-ABC123DEF4', hint: 'The measurement ID, starting with G-. Leave it empty when Google Analytics already runs inside your Tag Manager container, or each visit counts twice.' },
  ads: { label: 'Google Ads', pattern: /^AW-[0-9]{6,12}$/, example: 'AW-123456789', hint: 'The Google tag ID of your Ads account, starting with AW-. With a conversion label and its pages below, a visit to one of those pages counts as a conversion.' },
  ahrefs: { label: 'Ahrefs Web Analytics', pattern: /^[A-Za-z0-9+/=]{10,64}$/, example: 'a1B2c3D4e5F6g7H8i9J0kL', hint: 'The data-key from the snippet Ahrefs gives you (Web Analytics → your site → Install).' },
  skald: { label: 'Skald Analytics', pattern: /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, example: 'www.example.com', hint: 'Your site as Skald names it (the data-site value), such as www.example.com.' },
  // Plausible takes one domain, or several separated by commas (a roll-up of sites into one dashboard)
  plausible: { label: 'Plausible Analytics', pattern: /^(?=.{1,1000}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(,([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}){0,9}$/, example: 'example.com', hint: 'The domain you added in Plausible, such as example.com (several, separated by commas, for a roll-up).' },
});

export const GTM_LOADS = Object.freeze(['first-interaction', 'at-once']);
/** A Google Ads conversion's label (the part after the slash in send_to: AW-123456789/AbC-D_efG-h12). */
export const ADS_LABEL = /^[A-Za-z0-9_-]{4,40}$/;
/** A page a conversion fires on: a site path, no query or anchor. */
export const ADS_PAGE = /^\/[^\s?#<>"'\\]{0,300}$/;

const FEED_KEYS = ['id', 'title', 'description', 'path', 'collections', 'limit'];
const FEED_PATH = /^\/(?:[a-z0-9][a-z0-9-]*\/)*[a-z0-9][a-z0-9-]*\.xml$/;
const FEED_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SKIP_PATH = /^\/[^\s?#]*$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * The settings in `raw` (the parsed file, or null when it does not exist yet), checked: {head, issues}. `head` always
 * has every part (the defaults fill what is missing or wrong); `issues` are [{path, message}] in plain words, empty
 * when the file is fine. `collections` are the site's collection ids: a feed may only list those. `locales` are the
 * site's locale codes: the footer's translations may only name those. `head.feedMode` says what `feeds` asks for:
 * 'auto' (missing or []), 'off' (false) or 'own' (a list); feedsOf() turns it into the feeds the site gets.
 */
export function readHead(raw, { collections = [], locales = [] } = {}) {
  const issues = [];
  const bad = (p, message) => issues.push({ path: p, message });
  const head = structuredClone({ ...HEAD_DEFAULTS, markdown: { ...HEAD_DEFAULTS.markdown }, social: { ...SOCIAL_DEFAULTS, icons: { ...SOCIAL_DEFAULTS.icons } }, organization: orgDefaults(), sitemap: { ...SITEMAP_DEFAULTS }, robots: { ...ROBOTS_DEFAULTS, blockAi: [], disallow: [] }, tracking: { ...HEAD_DEFAULTS.tracking }, footer: footerDefaults() });
  head.feedMode = 'auto';
  if (raw === null || raw === undefined) return { head, issues };
  if (!isObj(raw)) return { head, issues: [{ path: '', message: 'The settings must be a JSON object.' }] };
  for (const k of Object.keys(raw)) if (!(k in HEAD_DEFAULTS) && k !== '$comment') bad(k, `“${k}” is not a setting here (markdown, feeds, social, organization, sitemap, robots, tracking, footer).`);

  if (raw.markdown !== undefined) {
    if (!isObj(raw.markdown)) bad('markdown', 'markdown must be an object.');
    else {
      for (const k of Object.keys(raw.markdown)) if (!(k in HEAD_DEFAULTS.markdown)) bad(`markdown.${k}`, `“${k}” is not a Markdown setting (pages, okf, llms, skip).`);
      for (const k of ['pages', 'okf', 'llms']) {
        if (raw.markdown[k] === undefined) continue;
        if (typeof raw.markdown[k] !== 'boolean') bad(`markdown.${k}`, `markdown.${k} must be true or false.`);
        else head.markdown[k] = raw.markdown[k];
      }
      if (raw.markdown.skip !== undefined) {
        if (!Array.isArray(raw.markdown.skip)) bad('markdown.skip', 'markdown.skip must be a list of page paths.');
        else
          raw.markdown.skip.forEach((p, i) => {
            if (typeof p === 'string' && SKIP_PATH.test(p)) head.markdown.skip.push(p);
            else bad(`markdown.skip.${i}`, `“${p}” is not a page path (it starts with / and has no ? or #).`);
          });
      }
    }
  }

  if (raw.feeds === false) head.feedMode = 'off';
  if (raw.feeds !== undefined) {
    if (raw.feeds !== false && !Array.isArray(raw.feeds)) bad('feeds', 'feeds must be a list of feeds, or false for no feeds.');
    else if (Array.isArray(raw.feeds)) {
      head.feedMode = feedModeOf(raw.feeds);
      const ids = new Set();
      const paths = new Set();
      raw.feeds.forEach((f, i) => {
        const at = `feeds.${i}`;
        if (!isObj(f)) return bad(at, 'Each feed must be an object.');
        for (const k of Object.keys(f)) if (!FEED_KEYS.includes(k)) bad(`${at}.${k}`, `“${k}” is not a feed setting (${FEED_KEYS.join(', ')}).`);
        for (const k of ['id', 'title', 'description', 'path']) if (f[k] !== undefined && typeof f[k] !== 'string') bad(`${at}.${k}`, `${k} must be text.`);
        const feed = { id: str(f.id), title: str(f.title), description: str(f.description), path: str(f.path), collections: [], limit: 50 };
        if (!FEED_ID.test(feed.id)) bad(`${at}.id`, 'A feed needs an id of small letters, digits and dashes (such as “blog”).');
        else if (ids.has(feed.id)) bad(`${at}.id`, `Two feeds are called “${feed.id}”.`);
        if (!feed.title) bad(`${at}.title`, 'A feed needs a title (feed readers show it).');
        if (!FEED_PATH.test(feed.path)) bad(`${at}.path`, 'A feed’s address ends in .xml, such as /rss.xml or /blog/rss.xml.');
        else if (paths.has(feed.path)) bad(`${at}.path`, `Two feeds use ${feed.path}.`);
        if (!Array.isArray(f.collections) || !f.collections.length) bad(`${at}.collections`, 'A feed lists at least one collection.');
        else
          for (const c of f.collections) {
            if (collections.length && !collections.includes(c)) bad(`${at}.collections`, `The site has no collection “${c}”.`);
            else if (typeof c !== 'string' || !c) bad(`${at}.collections`, 'Each collection is named by its id.');
            else if (feed.collections.includes(c)) bad(`${at}.collections`, `“${c}” is listed twice.`);
            else feed.collections.push(c);
          }
        if (f.limit !== undefined) {
          if (!Number.isInteger(f.limit) || f.limit < 1 || f.limit > 500) bad(`${at}.limit`, 'limit is a whole number from 1 to 500.');
          else feed.limit = f.limit;
        }
        ids.add(feed.id);
        paths.add(feed.path);
        head.feeds.push(feed);
      });
      head.feeds = head.feeds.filter((f) => FEED_ID.test(f.id) && f.title && FEED_PATH.test(f.path) && f.collections.length);
    }
  }

  readSocial(raw.social, head.social, bad);
  readOrganization(raw.organization, head.organization, bad);
  readSitemap(raw.sitemap, head.sitemap, bad);
  readRobots(raw.robots, head.robots, bad);
  readFooter(raw.footer, head.footer, bad, { locales });

  if (raw.tracking !== undefined) {
    if (!isObj(raw.tracking)) bad('tracking', 'tracking must be an object.');
    else {
      for (const [k, t] of Object.entries(TRACKERS)) {
        if (raw.tracking[k] !== undefined && raw.tracking[k] !== null && typeof raw.tracking[k] !== 'string') {
          bad(`tracking.${k}`, `The ${t.label} ID must be text, such as ${t.example}.`);
          continue;
        }
        const v = str(raw.tracking[k]);
        if (!v) continue;
        if (t.pattern.test(v)) head.tracking[k] = v;
        else bad(`tracking.${k}`, `“${v}” is not a ${t.label} ID (such as ${t.example}).`);
      }
      if (raw.tracking.gtmLoad !== undefined) {
        if (GTM_LOADS.includes(raw.tracking.gtmLoad)) head.tracking.gtmLoad = raw.tracking.gtmLoad;
        else bad('tracking.gtmLoad', `gtmLoad is one of ${GTM_LOADS.join(', ')}.`);
      }
      // the Google Ads conversion: its label and the pages it fires on (a thank-you page), with the Ads ID
      const label = str(raw.tracking.adsLabel);
      if (raw.tracking.adsLabel !== undefined && raw.tracking.adsLabel !== null && typeof raw.tracking.adsLabel !== 'string') bad('tracking.adsLabel', 'The conversion label must be text, such as AbC-D_efG-h12.');
      else if (label && !ADS_LABEL.test(label)) bad('tracking.adsLabel', `“${label}” is not a conversion label (letters, digits, - and _, such as AbC-D_efG-h12).`);
      else if (label) head.tracking.adsLabel = label;
      if (raw.tracking.adsPages !== undefined) {
        if (!Array.isArray(raw.tracking.adsPages)) bad('tracking.adsPages', 'adsPages must be a list of pages, such as ["/thank-you/"].');
        else {
          const pages = [];
          raw.tracking.adsPages.forEach((p, i) => {
            const t = str(p);
            if (!t) return;
            if (!ADS_PAGE.test(t)) bad(`tracking.adsPages.${i}`, `“${t}” is not a page of the site: a path that starts with /, such as /thank-you/.`);
            else if (!pages.includes(t)) pages.push(t);
          });
          if (pages.length > 20) bad('tracking.adsPages', 'At most 20 pages.');
          else head.tracking.adsPages = pages;
        }
      }
      if ((head.tracking.adsLabel || head.tracking.adsPages.length) && !head.tracking.ads) bad('tracking.ads', 'A conversion needs the Google Ads ID (AW-…) it belongs to.');
      if (head.tracking.adsLabel && !head.tracking.adsPages.length) bad('tracking.adsPages', 'Name the pages the conversion fires on, such as /thank-you/.');
      if (head.tracking.adsPages.length && !head.tracking.adsLabel) bad('tracking.adsLabel', 'The pages need the conversion label they count for.');
      for (const k of Object.keys(raw.tracking)) if (!(k in TRACKERS) && !['gtmLoad', 'adsLabel', 'adsPages'].includes(k)) bad(`tracking.${k}`, `“${k}” is not a tracking tool Markstage knows (${Object.keys(TRACKERS).join(', ')}).`);
    }
  }
  return { head, issues };
}

/** True when the settings ask for any tracking tag. */
export const tracks = (head) => Object.keys(TRACKERS).some((k) => head.tracking[k]);

/** The Markdown copy's address for a page path: "/a/b/" -> "/a/b.md", "/" -> "/index.md", "/a.html" -> "/a.md". */
export function markdownPath(pagePath) {
  const p = String(pagePath || '/').split(/[?#]/)[0];
  if (p === '/' || p === '') return '/index.md';
  return p.replace(/\/index\.html$/, '/').replace(/\.html$/, '').replace(/\/$/, '') + '.md';
}
