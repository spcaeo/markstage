import { defineConfig } from '@markstage/astro';

export default defineConfig({
  siteName: 'Example',
  siteUrl: 'https://www.example.com',
  lists: { kinds: ['list'] },
  collections: [{ id: 'posts', label: 'Articles', format: 'md', dir: 'content/posts', hasStatus: true, url: '/blog/{id}/' }],
});
