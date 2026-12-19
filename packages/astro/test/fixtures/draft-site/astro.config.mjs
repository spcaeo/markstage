// A small site of section pages for the tests of the page drawn with unsaved changes (test/draft*.test.mjs).
import { defineConfig } from 'astro/config';
import markstage from '@markstage/astro';

export default defineConfig({ site: 'https://www.example.com', trailingSlash: 'always', devToolbar: { enabled: false }, vite: { resolve: { alias: { '@media': new URL('./src/assets', import.meta.url).pathname } } }, integrations: [markstage()] });
