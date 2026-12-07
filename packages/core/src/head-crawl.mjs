// The `sitemap` and `robots` parts of the head settings: whether the build writes /sitemap.xml and /robots.txt, whether
// the sitemap lists pictures, which AI crawlers robots.txt keeps out and which paths it disallows (docs/HEAD-KIT.md
// "Sitemap and robots.txt"). Pure; head.mjs's readHead() calls readSitemap() and readRobots().

export const SITEMAP_DEFAULTS = Object.freeze({ enabled: false, images: false });
export const ROBOTS_DEFAULTS = Object.freeze({ enabled: false, blockAi: Object.freeze([]), disallow: Object.freeze([]) });

/**
 * The AI crawlers a site may keep out: the id the settings use, the user-agent a crawler sends (what robots.txt names),
 * who runs it and what it is for, in plain words. Stopping one of these asks it to stay away; it is not a lock.
 */
export const AI_CRAWLERS = Object.freeze([
  { id: 'gptbot', agent: 'GPTBot', by: 'OpenAI', what: 'collects pages to train ChatGPT models' },
  { id: 'oai-searchbot', agent: 'OAI-SearchBot', by: 'OpenAI', what: 'finds pages to show in ChatGPT search' },
  { id: 'chatgpt-user', agent: 'ChatGPT-User', by: 'OpenAI', what: 'opens a page when a ChatGPT user asks about it' },
  { id: 'claudebot', agent: 'ClaudeBot', by: 'Anthropic', what: 'collects pages to train Claude models' },
  { id: 'claude-searchbot', agent: 'Claude-SearchBot', by: 'Anthropic', what: 'finds pages to show in Claude answers' },
  { id: 'claude-user', agent: 'Claude-User', by: 'Anthropic', what: 'opens a page when a Claude user asks about it' },
  { id: 'google-extended', agent: 'Google-Extended', by: 'Google', what: 'lets Google use pages to train Gemini (search is not affected)' },
  { id: 'perplexitybot', agent: 'PerplexityBot', by: 'Perplexity', what: 'finds pages to show in Perplexity answers' },
  { id: 'perplexity-user', agent: 'Perplexity-User', by: 'Perplexity', what: 'opens a page when a Perplexity user asks about it' },
  { id: 'applebot-extended', agent: 'Applebot-Extended', by: 'Apple', what: 'lets Apple use pages to train its AI models (search is not affected)' },
  { id: 'ccbot', agent: 'CCBot', by: 'Common Crawl', what: 'builds the open web archive many AI models are trained on' },
  { id: 'bytespider', agent: 'Bytespider', by: 'ByteDance', what: 'collects pages for ByteDance AI products' },
  { id: 'meta-externalagent', agent: 'Meta-ExternalAgent', by: 'Meta', what: 'collects pages to train Meta AI models' },
]);

const DISALLOW_PATH = /^\/[^\s?#]*$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `raw` (the file's `sitemap`) checked into `sitemap` (a copy of the defaults, updated); problems go to `bad(path, message)`. */
export function readSitemap(raw, sitemap, bad) {
  if (raw === undefined) return;
  if (!isObj(raw)) return bad('sitemap', 'sitemap must be an object.');
  for (const k of Object.keys(raw)) if (!(k in SITEMAP_DEFAULTS)) bad(`sitemap.${k}`, `“${k}” is not a sitemap setting (enabled, images).`);
  for (const k of Object.keys(SITEMAP_DEFAULTS)) {
    if (raw[k] === undefined) continue;
    if (typeof raw[k] !== 'boolean') bad(`sitemap.${k}`, `sitemap.${k} must be true or false.`);
    else sitemap[k] = raw[k];
  }
}

/** `raw` (the file's `robots`) checked into `robots`. */
export function readRobots(raw, robots, bad) {
  if (raw === undefined) return;
  if (!isObj(raw)) return bad('robots', 'robots must be an object.');
  for (const k of Object.keys(raw)) if (!(k in ROBOTS_DEFAULTS)) bad(`robots.${k}`, `“${k}” is not a robots.txt setting (enabled, blockAi, disallow).`);
  if (raw.enabled !== undefined) {
    if (typeof raw.enabled !== 'boolean') bad('robots.enabled', 'robots.enabled must be true or false.');
    else robots.enabled = raw.enabled;
  }
  if (raw.blockAi !== undefined) {
    if (!Array.isArray(raw.blockAi)) bad('robots.blockAi', 'blockAi must be a list of crawler ids.');
    else
      raw.blockAi.forEach((id, i) => {
        if (!AI_CRAWLERS.some((c) => c.id === id)) bad(`robots.blockAi.${i}`, `“${id}” is not an AI crawler Markstage knows (${AI_CRAWLERS.map((c) => c.id).join(', ')}).`);
        else if (!robots.blockAi.includes(id)) robots.blockAi.push(id);
      });
  }
  if (raw.disallow !== undefined) {
    if (!Array.isArray(raw.disallow)) bad('robots.disallow', 'disallow must be a list of page paths.');
    else
      raw.disallow.forEach((p, i) => {
        if (typeof p === 'string' && DISALLOW_PATH.test(p) && p.length <= 200) {
          if (!robots.disallow.includes(p)) robots.disallow.push(p);
        } else bad(`robots.disallow.${i}`, `“${p}” is not a path that starts with / (and has no ? or #).`);
      });
  }
}

/** The text of robots.txt for settings. `sitemapUrl`: the sitemap's address, or null for no Sitemap line. */
export function robotsText(robots, { sitemapUrl = null } = {}) {
  const lines = ['User-agent: *'];
  if (robots.disallow.length) for (const p of robots.disallow) lines.push(`Disallow: ${p}`);
  else lines.push('Allow: /');
  for (const id of robots.blockAi) {
    const c = AI_CRAWLERS.find((x) => x.id === id);
    if (c) lines.push('', `User-agent: ${c.agent}`, 'Disallow: /');
  }
  if (sitemapUrl) lines.push('', `Sitemap: ${sitemapUrl}`);
  return `${lines.join('\n')}\n`;
}
