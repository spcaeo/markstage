import { defineConfig } from '@markstage/astro';

export default defineConfig({
  siteName: 'Example',
  siteUrl: 'https://www.example.com',
  head: { file: 'src/site/head.json' },
  media: { dir: 'public/uploads' },
  // the built-in redirects store (src/site/redirects.json), with the nginx file too
  redirects: { nginx: true },
  collections: [
    {
      id: 'posts',
      label: 'Posts',
      format: 'md',
      dir: 'src/content/posts',
      url: '/blog/{id}/',
      fields: { excerpt: 'description', date: 'date' },
      settings: [
        { type: 'image', key: 'cover.src', alt: 'cover.alt', label: 'Cover' },
        { type: 'seo', title: 'seo.title', description: 'seo.description' },
        { type: 'social', title: 'seo.ogTitle', description: 'seo.ogDescription', image: 'seo.ogImage' },
      ],
      schema: { type: 'BlogPosting', image: 'cover.src', datePublished: 'date', articleSection: 'category' },
    },
    {
      id: 'pages',
      label: 'Pages',
      format: 'json',
      dir: 'src/content/pages',
      url: '{uri}',
      fields: { url: 'uri' },
      settings: [
        { type: 'seo', title: 'seo.title', description: 'seo.description' },
        { type: 'social', title: 'seo.ogTitle', description: 'seo.ogDescription', image: 'seo.ogImage' },
      ],
    },
  ],
});
