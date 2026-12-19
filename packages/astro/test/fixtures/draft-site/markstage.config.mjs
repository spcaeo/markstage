import { defineConfig } from '@markstage/astro';

export default defineConfig({
  siteName: 'Example',
  siteUrl: 'https://www.example.com',
  schema: { astro: true },
  collections: [{ id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', url: '{uri}' }],
});
