// A tiny two-locale site for the footer parts' build test (test/footer-build.test.mjs): <BuiltWith /> on every page.
import { defineConfig } from 'astro/config';
import markstage from '@markstage/astro';

export default defineConfig({ site: 'https://www.example.com', trailingSlash: 'always', integrations: [markstage()] });
