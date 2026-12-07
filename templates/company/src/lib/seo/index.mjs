// The search set-up as one line in astro.config.mjs: the build checks (they look at what Markstage's head kit and redirects
// step wrote). Add it after markstage(), whose head kit writes the Markdown copies, the sitemap and robots.txt, and whose
// redirects step writes _redirects and the redirect pages, so the checks find them.
import { checks } from './check.mjs';

export const seo = () => [checks()];
