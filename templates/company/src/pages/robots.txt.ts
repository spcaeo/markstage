// robots.txt: every crawler may read everything, and the sitemap index is named. Pages that should stay out of search
// say so themselves with a noindex rule, which a crawler can only read if robots.txt lets it fetch the page.
import type { APIRoute } from 'astro';
import { absolute } from '../lib/seo/urls.mjs';

export const GET: APIRoute = () =>
  new Response(['User-agent: *', 'Allow: /', '', `Sitemap: ${absolute('/sitemap.xml')}`, ''].join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
