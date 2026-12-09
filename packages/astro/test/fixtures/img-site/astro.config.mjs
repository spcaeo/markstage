// A tiny site for the Img component test (test/img-build.test.mjs): the first pictures of a page load early.
import { defineConfig } from 'astro/config';
import markstage from '@markstage/astro';

export default defineConfig({ site: 'https://www.example.com', trailingSlash: 'always', integrations: [markstage()] });
