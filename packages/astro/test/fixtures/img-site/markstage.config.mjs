import { defineConfig } from '@markstage/astro';

export default defineConfig({
  siteName: 'Example',
  siteUrl: 'https://www.example.com',
  images: { eager: 2 },
  collections: [{ id: 'posts', label: 'Articles', format: 'md', dir: 'content/posts', url: '/blog/{id}/' }],
});
