// The footer parts' test site: two locales (English at the root, French under /fr), the head settings with the
// footer's words and their French translation (src/site/head.json), and one dated collection.
export default {
  siteName: 'Example Co',
  siteUrl: 'https://www.example.com',
  head: { file: 'src/site/head.json' },
  locales: [
    { code: 'en', prefix: '', label: 'English', default: true },
    { code: 'fr', prefix: '/fr', label: 'Français' },
  ],
  collections: [{ id: 'posts', label: 'Posts', format: 'md', dir: 'src/content/posts', url: '/blog/{id}/', fields: { excerpt: 'description', date: 'date' } }],
};
