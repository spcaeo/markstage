// What the editor's fields do to the head tags of the built site: the social card's own words, the description a page
// falls back to, and the spelling of a regional copy reaching the structured data. One throwaway copy of the template,
// built once with a few extra entries; it is removed when the test ends.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { copyTemplate } from './editor-support.mjs';

let site;

const meta = (html, attr, name) => html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`))?.[1];
/** The graph of a built page's structured data, as objects. */
const graph = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
const find = (nodes, type) => nodes.find((n) => n['@type'] === type);

const FAQ_PAGE = {
  uri: '/head-faq/',
  title: 'Questions about color',
  seo: { description: 'Questions people ask about color.' },
  sections: [
    {
      discriminant: 'faq',
      value: {
        heading: 'Questions',
        faqs: [{ q: 'Which color do you favor?', a: '<p>Your <span translate="no">color</span> and the favorite one.</p>' }],
      },
    },
  ],
};
const NO_DESCRIPTION_PAGE = {
  uri: '/head-plain/',
  title: 'A page with no description',
  sections: [{ discriminant: 'prose', value: { html: `<p>${'The opening words of this page are what a search result shows, so they have to read well. '.repeat(4)}</p>` } }],
};
const POST = (title, extra, body) => `---
title: ${title}
${extra}
date: 2026-12-02T09:00:00Z
author: color-lab
topic: guides
---

${body}
`;
const VIDEO = `A favorite color, said out loud.

<div class="video" data-video="aBcD3fGh1Jk" data-title="Choose a color" data-length="1:00" data-date="2026-12-02" data-poster="posts/video-poster-pilot-week.svg">

How to center a plan on one color.

- 0:00 Start
</div>
`;

before(async () => {
  site = copyTemplate((dir) => {
    // a company, a tagline and a person whose words an American speller would change, and whose names it must not
    const settings = `${dir}/src/content/settings/site.json`;
    const fs = process.getBuiltinModule('node:fs');
    const text = fs.readFileSync(settings, 'utf8');
    fs.writeFileSync(settings, text.replace(/"name": "[^"]*"/, '"name": "Color Works"').replace(/"tagline": "[^"]*"/, '"tagline": "A colorful company that helps teams organize"'));
  });
  // a share picture of the post's own (only a raster picture can be one)
  site.write('src/assets/uploads/posts/own-card.png', '');
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: '#336699' } }).png().toFile(site.file('src/assets/uploads/posts/own-card.png'));
  site.write('src/content/authors/color-lab.json', JSON.stringify({ name: 'Color Lab', role: 'Organizer of color workshops' }));
  site.write('src/content/pages/head-faq.json', JSON.stringify(FAQ_PAGE));
  site.write('src/content/pages/head-plain.json', JSON.stringify(NO_DESCRIPTION_PAGE));
  site.write('src/content/posts/head-card.md', POST('A post about color', 'description: A favorite color.\nseo:\n  ogTitle: The share title\n  ogDescription: The share words\n  ogImage: posts/own-card.png', VIDEO));
  site.write('src/content/posts/head-fallback.md', POST('Another post about color', 'description: A favorite color.', 'Plain body.'));
  site.write('src/content/posts/head-nodesc.md', POST('A third post about color', '', 'The first paragraph of a post with no description, and it carries on for a good while longer than a search result could ever show, so it must be cut cleanly at the end of a word. Then a second sentence.\n\nAnd a second paragraph.'));
  site.build();
});

after(() => site?.cleanup());

test('the social card uses its own title, description and picture, and falls back to the page\'s', () => {
  const card = site.dist('guides/head-card/index.html');
  for (const [attr, name] of [['property', 'og:title'], ['name', 'twitter:title']]) assert.equal(meta(card, attr, name), 'The share title', name);
  for (const [attr, name] of [['property', 'og:description'], ['name', 'twitter:description']]) assert.equal(meta(card, attr, name), 'The share words', name);
  assert.match(card, /<title>A post about color · Color Works<\/title>/, 'the page title is not the card title');
  assert.equal(meta(card, 'name', 'description'), 'A favorite color.', 'the search description is not the card description');
  assert.match(meta(card, 'property', 'og:image'), /own-card/);
  assert.match(meta(card, 'name', 'twitter:image'), /own-card/);

  const plain = site.dist('guides/head-fallback/index.html');
  assert.equal(meta(plain, 'property', 'og:title'), 'Another post about color');
  assert.equal(meta(plain, 'name', 'twitter:description'), 'A favorite color.');
  assert.match(meta(plain, 'property', 'og:image'), /share-default/, 'no picture of its own: the site\'s default');
});

test('a post or page with no description gets the start of its own text, cut cleanly', () => {
  const post = meta(site.dist('guides/head-nodesc/index.html'), 'name', 'description');
  assert.ok(post.startsWith('The first paragraph of a post with no description'), post);
  assert.ok(post.length <= 156 && post.endsWith('…'), `cut at a word with an ellipsis: ${post}`);
  assert.ok(!/\s…$/.test(post) && !post.includes('Then a second'), post);

  const page = meta(site.dist('head-plain/index.html'), 'name', 'description');
  assert.ok(page.startsWith('The opening words of this page are what a search result shows'), page);
  assert.ok(page.length <= 156, `${page.length} characters`);
});

test('in the British copy the text of the structured data is respelled like the visible text; names are not', () => {
  const us = graph(site.dist('head-faq/index.html'));
  const gb = graph(site.dist('en-gb/head-faq/index.html'));
  const question = (nodes) => find(nodes, 'FAQPage').mainEntity[0];
  assert.equal(question(us).name, 'Which color do you favor?', 'the US copy keeps its spelling');
  assert.equal(question(gb).name, 'Which colour do you favour?');
  // a part marked translate="no" keeps its spelling, the words around it do not
  assert.equal(question(gb).acceptedAnswer.text, 'Your color and the favourite one.');

  const org = (nodes) => find(nodes, 'Organization');
  assert.equal(org(us).description, 'A colorful company that helps teams organize');
  assert.equal(org(gb).description, 'A colourful company that helps teams organise');
  assert.equal(org(gb).name, 'Color Works', 'the company\'s name is never respelled');
  assert.equal(meta(site.dist('en-gb/index.html'), 'property', 'og:site_name'), 'Color Works');

  const postUs = graph(site.dist('guides/head-card/index.html'));
  const postGb = graph(site.dist('en-gb/guides/head-card/index.html'));
  assert.equal(find(postUs, 'Person').jobTitle, 'Organizer of color workshops');
  assert.equal(find(postGb, 'Person').jobTitle, 'Organiser of colour workshops');
  assert.equal(find(postGb, 'Person').name, 'Color Lab', 'a person\'s name is never respelled');
  assert.equal(find(postUs, 'VideoObject').name, 'Choose a color');
  assert.equal(find(postGb, 'VideoObject').name, 'Choose a colour');
  assert.match(find(postGb, 'VideoObject').description, /centre a plan on one colour/);
});
