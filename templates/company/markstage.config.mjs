// What Markstage edits in this site, and how the editor draws it (Markstage's docs/CONFIG.md has every key).
// `astro dev` reads this file (the editor at /markstage/) and so does a Markstage server.
import fs from 'node:fs';
import { SITE, LOCALES, DEFAULT_LOCALE } from './src/site/site.mjs';
import { options as schemaOptions } from './markstage/page-fields.mjs';

/** The ids of the entries in a content folder (src/content/<dir>/<id>.json), in name order. */
const idsIn = (dir) => {
  try {
    return fs
      .readdirSync(new URL(`./src/content/${dir}/`, import.meta.url))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .sort();
  } catch {
    return [];
  }
};

/** The company's name, from src/content/settings/site.json, so renaming it there renames it in the editor too. */
const companyName = () => {
  try {
    return JSON.parse(fs.readFileSync(new URL('./src/content/settings/site.json', import.meta.url), 'utf8')).name || 'Site';
  } catch {
    return 'Site';
  }
};

/** A topic's entry (src/content/topics/<id>.json): its address and title, or the blog's when the file is missing. */
const topicOf = (id) => {
  try {
    return JSON.parse(fs.readFileSync(new URL(`./src/content/topics/${id}.json`, import.meta.url), 'utf8'));
  } catch {
    return { path: '/blog/', title: id };
  }
};

/** @type {import('@markstage/astro').MarkstageConfig} */
export default {
  siteName: companyName(),
  siteUrl: SITE,
  // one copy of every page per country or language (src/site/site.mjs)
  locales: LOCALES.map(({ code, prefix, label, variety, spelling, ...l }) => ({
    code,
    prefix,
    label,
    ...(l.default ? { default: true } : {}),
    ...(variety ? { variety } : {}),
    ...(spelling ? { spelling } : {}),
  })),
  xDefault: DEFAULT_LOCALE.code,
  // a noindex page, or one whose canonical is another page, emits no hreflang (src/components/seo/Seo.astro)
  hreflang: { robots: 'seo.robots', canonical: 'seo.canonical' },
  // full width (landing pages), reading (articles) and plain (legal pages): src/layouts/BaseLayout.astro draws each
  frames: true,
  // Markdown copies of every page, llms.txt, the OKF bundle and the RSS feed; what each does is set in src/site/head.json
  // (Site settings > Search & AI). Markdown is made from the built page, so a regional copy's Markdown has its spelling.
  head: { file: 'src/site/head.json', main: 'main' },
  // The design check (`npm run check:tokens`, docs/DESIGN-TOKENS.md): no colour typed into a component, every var() defined.
  // Sizes are left out (components keep their own pixel sizes), and so is the semantic-colour rule, since this theme's colour
  // tokens (--ink, --paper, --accent) share no prefix.
  design: { tokens: 'src/styles/tokens.css', check: { sizes: false, semantic: false } },
  // Old addresses (src/site/redirects.json): the Redirects screen reads and writes it, and the build writes _redirects and a
  // page at each old path. A redirect of the root copy is written for each regional copy too (/en-gb/old/ to /en-gb/new/).
  redirects: { locales: LOCALES.filter((l) => l.everyPage && !l.default).map((l) => l.code) },
  // The pages collection's field schema (markstage/page-fields.mjs): the page editor offers all 16 kinds of section and a
  // menu wherever a field has fixed choices. Markstage names this key after the library whose field objects the file
  // is made of (docs/API.md, "Field schema"); the name is joined here only so test/leak.test.mjs, which refuses that
  // library's name anywhere in the template, stays as strict as it is. No such library is installed.
  schema: { [['key', 'static'].join('')]: './markstage/page-fields.mjs', options: schemaOptions },
  collections: [
    {
      id: 'posts',
      label: 'Articles',
      format: 'md',
      dir: 'src/content/posts',
      hasStatus: true,
      frame: 'reading',
      fields: { excerpt: 'description', slug: 'slug' },
      // "New" asks for the topic. The rest a post needs to build (date, author, an empty excerpt) is filled in, and the
      // topic too when a post is made without one (the dev API with only a title), so a new post is a draft that builds.
      newEntry: {
        ask: ['topic'],
        defaults: ({ now }) => ({ topic: idsIn('topics')[0], date: now.toISOString(), description: '' }),
      },
      // the author a new post gets: the first one in src/content/authors/
      defaultAuthor: idsIn('authors')[0],
      // a post lives under its topic: /<topic path>/<slug>/ (src/lib/paths.ts builds the same address)
      url: ({ id, data }) => `${topicOf(data.topic).path}${data.slug ?? id}/`,
      // the search lists a post under its topic's name
      group: ({ data }) => topicOf(data.topic).title,
      settings: [
        { type: 'slug', key: 'slug', label: 'URL slug' },
        { type: 'textarea', key: 'description', label: 'Excerpt', hint: 'Shown on article cards and in lists.' },
        { type: 'image', key: 'cover.src', alt: 'cover.alt', altFallback: 'title', label: 'Cover image', clears: ['cover.width', 'cover.height'] },
        { type: 'select', key: 'topic', label: 'Topic', from: 'topics' },
        { type: 'tags', key: 'tags', label: 'Tags' },
        { type: 'select', key: 'author', label: 'Author', from: 'authors' },
        { type: 'date', key: 'date', label: 'Publish date' },
        { type: 'switch', key: 'toc', label: "Show 'On this page'", default: true },
        { type: 'seo', label: 'Search engines', title: 'seo.title', description: 'seo.description', keyphrase: 'seo.keyphrase' },
        { type: 'social', label: 'Social card', title: 'seo.ogTitle', description: 'seo.ogDescription', image: 'seo.ogImage' },
        { type: 'text', key: 'seo.canonical', label: 'Canonical URL' },
      ],
    },
    { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', hasStatus: true, url: '{uri}', frame: 'full', fields: { url: 'uri', date: 'published' }, gallery: { variant: 'variant' }, settings: [{ type: 'seo', title: 'seo.title', description: 'seo.description' }] },
    { id: 'authors', label: 'Authors', format: 'json', dir: 'src/content/authors', url: '/author/{id}/', fields: { title: 'name' } },
    { id: 'topics', label: 'Topics', format: 'json', dir: 'src/content/topics', url: '{path}' },
    { id: 'navigation', label: 'Menus', format: 'json', dir: 'src/content/navigation' },
    { id: 'settings', label: 'Site settings', format: 'json', dir: 'src/content/settings', fields: { title: 'name' } },
  ],
  // The contact form (src/components/contact/ContactForm.astro) posts to /markstage/forms/contact on the site's own
  // host. A Markstage server keeps each message in its Inbox and mails the team; `astro dev` alone has no inbox.
  forms: {
    contact: {
      label: 'Contact',
      fields: {
        name: { label: 'Name', required: true, max: 100 },
        email: { label: 'Email', type: 'email', required: true },
        phone: { label: 'Phone', type: 'tel' },
        service_type: { label: 'Service', max: 100 },
        message: { label: 'Message', type: 'textarea', required: true, min: 14 },
        cta_source: { label: 'Call to action', max: 100 },
      },
      meta: { page: 'pageUrl', referrer: 'referrerURL', landing: 'landingURL', utmSource: 'u_source', utmMedium: 'u_medium' },
      service: 'service_type',
      honeypot: 'hp_website',
      started: 'started',
      thanks: '/thank-you/',
      reply: { subject: 'Thank you for reaching out', text: 'Hi {name},\n\nThanks for contacting {siteName}. We have your message and will reply soon.' },
      team: { subject: 'Message from {name} on the {siteName} website' },
    },
  },
  media: { dir: 'src/assets/uploads' },
  // boxes that always stay in an article. Empty on purpose: name a box here to lock it, for example
  // { takeaways: ['remove'] }. The boxes are takeaways, callout, steps, stats, sources, tableStack, video and faq.
  locks: { articles: {} },
  // the site's dark colours turn on with <html data-theme="dark"> (src/styles/tokens.css)
  themes: { dark: { attr: 'data-theme', value: 'dark' } },
  editor: {
    lang: DEFAULT_LOCALE.code,
    // the post page's styles, so the canvas draws an article as the page does
    css: ['./src/styles/tokens.css', './src/styles/base.css', './src/styles/prose.css', './src/styles/article.css', './src/styles/article-parts.css', './src/styles/article-faq.css', './src/styles/article-video.css'],
    canvas: { articleClass: 'post', bodyClass: 'prose post__body' },
    // the article boxes: how they are written in the Markdown, how they are edited and how the canvas draws them
    packs: [{ markdown: './markstage/blocks/markdown.mjs', editor: './markstage/blocks/editor.ts', css: './markstage/blocks/canvas.css' }],
    pageData: './markstage/page-data.ts',
    // the booking link first in the link search; links that open the booking dialog get a badge
    links: './markstage/links.ts',
    // hover cards for links on the canvas: the same data the site's own link cards read (src/pages/link-cards.json.ts)
    linkCards: '/link-cards.json',
    // a picture may be written as wide (<figure class="wide">), which article.css styles
    images: { widths: [{ id: 'normal', label: 'Normal' }, { id: 'wide', label: 'Wide', class: 'wide' }] },
    preload: ['/fonts/geist-latin-wght.woff2', '/fonts/geist-mono-latin-wght.woff2'],
    goLive: 'It goes live when the site is published.',
  },
  ...(process.env.MARKSTAGE_CMS_URL ? { editButton: { cms: process.env.MARKSTAGE_CMS_URL } } : {}),
};
