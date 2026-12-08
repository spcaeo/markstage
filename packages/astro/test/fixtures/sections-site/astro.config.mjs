// A tiny site for the list section test (test/sections.test.mjs): posts as files, a blog page that lists them.
import { defineConfig } from 'astro/config';
import markstage from '@markstage/astro';

export default defineConfig({ site: 'https://www.example.com', trailingSlash: 'always', integrations: [markstage()] });
