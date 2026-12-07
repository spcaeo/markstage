// A tiny site for the head component's build test (test/seo-build.test.mjs): two JSON pages, one Markdown post.
import { defineConfig } from 'astro/config';
import markstage from '@markstage/astro';

export default defineConfig({ site: 'https://www.example.com', trailingSlash: 'always', integrations: [markstage()] });
