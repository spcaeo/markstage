// The search set-up as one line in astro.config.mjs: redirect files, sitemaps and the build checks, in that order
// (the checks look at what the others wrote). Add it after markstage(), whose head kit writes the Markdown copies and
// llms.txt first, so a link to them is found.
import { redirectFiles } from './redirects.mjs';
import { sitemaps } from './sitemap.mjs';
import { checks } from './check.mjs';

export const seo = () => [redirectFiles(), sitemaps(), checks()];
