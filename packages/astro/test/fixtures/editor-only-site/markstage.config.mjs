import { defineConfig } from '@markstage/astro';

export default defineConfig({
  siteName: 'Example',
  siteUrl: 'https://www.example.com',
  head: { file: 'src/site/head.json' },
  collections: [{ id: 'settings', label: 'Settings', format: 'json', dir: 'src/content/settings' }],
  // the settings page is built for the editor only; so are these (a prefix ends in "/*")
  settings: { collection: 'settings', entry: 'site', page: '/site-settings/', parts: { header: 'Header' }, editorOnly: true },
  editorOnly: ['/article-settings/', '/tools/*'],
});
