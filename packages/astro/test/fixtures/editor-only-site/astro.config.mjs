// A tiny site for the editor-only pages test (test/editor-only.test.mjs): two pages visitors need, two settings pages and
// a folder of tools that only the editor needs.
import { defineConfig } from 'astro/config';
import markstage from '@markstage/astro';

export default defineConfig({ site: 'https://www.example.com', trailingSlash: 'always', integrations: [markstage()] });
