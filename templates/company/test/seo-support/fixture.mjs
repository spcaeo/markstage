// A throwaway copy of the template with a few extra entries, built once, so a test can prove what the site's own
// demo content does not happen to show (a noindex page, a canonical that names another page, American spelling, code
// that must not be respelled). It lives in the system's temporary folder and is deleted when the test ends.
// The copy gets its own small layouts for pages, posts and topics, so these tests judge the search set-up on its own,
// whatever the layouts of the other areas do with it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { BRITISH } from '../copies.mjs';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SKIP = /(^|\/)(dist|dist-private|\.astro|\.astro-cache|\.markstage|node_modules|test)(\/|$)/;

/** Astro's command line, run with this Node: `npx` would look for it on the network when the packages are above the copy. */
const astroBin = () => path.join(modulesDir(), 'astro', 'bin', 'astro.mjs');

/** The folder packages are found in: the template's own node_modules, else the one above it (a monorepo checkout). */
function modulesDir() {
  if (fs.existsSync(path.join(root, 'node_modules', 'astro'))) return path.join(root, 'node_modules');
  const pkg = createRequire(path.join(root, 'package.json')).resolve('astro/package.json');
  return path.resolve(path.dirname(pkg), '..');
}

const LAYOUT_PAGE = `---
import BaseLayout from './BaseLayout.astro';
const d = Astro.props.page.data;
---
<BaseLayout seo={{ title: d.seo.title ?? d.title, description: d.seo.description, canonical: d.seo.canonical, robots: d.seo.robots }} frame="plain">
  <h1>{d.title}</h1>
</BaseLayout>
`;
const LAYOUT_POST = `---
import { render } from 'astro:content';
import BaseLayout from './BaseLayout.astro';
const { post } = Astro.props;
const d = post.data;
const { Content } = await render(post);
---
<BaseLayout seo={{ title: d.title, description: d.description, type: 'article', published: d.date, modified: d.modified, author: d.author, canonical: d.seo.canonical, robots: d.seo.robots }} frame="reading">
  <article><h1>{d.title}</h1><div class="prose"><Content /></div></article>
</BaseLayout>
`;
const LAYOUT_TOPIC = `---
import BaseLayout from './BaseLayout.astro';
const d = Astro.props.topic.data;
---
<BaseLayout seo={{ title: d.title, description: d.description }} frame="plain"><h1>{d.title}</h1></BaseLayout>
`;
const FOOTER = `---
import RegionSelect from '../region/RegionSelect.astro';
---
<footer><RegionSelect /></footer>
`;

// The fixture's own routes: the home page apart from the rest (an Astro i18n copy renders the empty address of a rest
// route as a 404), and no page that belongs to a translated language's folder (that language has its own route).
const ROUTE_HOME = `---
import { getEntry } from 'astro:content';
import PageLayout from '../layouts/PageLayout.astro';
const home = (await getEntry('pages', 'home'))!;
---
<PageLayout page={home} />
`;
const ROUTE_REST = `---
import { getCollection } from 'astro:content';
import PageLayout from '../layouts/PageLayout.astro';
import PostLayout from '../layouts/PostLayout.astro';
import TopicLayout from '../layouts/TopicLayout.astro';
import { isLive } from '../lib/live';
import { inTranslatedCopy } from '../lib/seo/i18n.mjs';
import { postPath, slugParam } from '../lib/paths';

export async function getStaticPaths() {
  const [pages, posts, topics] = await Promise.all([getCollection('pages', isLive), getCollection('posts', isLive), getCollection('topics')]);
  const topicOf = new Map(topics.map((t) => [t.id, t]));
  const taken = new Set(pages.map((p) => p.data.uri));
  return [
    ...pages.filter((p) => p.data.uri !== '/' && !inTranslatedCopy(p.data.uri)).map((entry) => ({ params: { slug: slugParam(entry.data.uri) }, props: { kind: 'page', entry } })),
    ...topics.filter((t) => !taken.has(t.data.path)).map((entry) => ({ params: { slug: slugParam(entry.data.path) }, props: { kind: 'topic', entry } })),
    ...posts.map((entry) => {
      const topic = topicOf.get(entry.data.topic)!;
      return { params: { slug: slugParam(postPath(topic.data.path, entry.data.slug ?? entry.id)) }, props: { kind: 'post', entry, topic } };
    }),
  ];
}
const props = Astro.props;
---
{props.kind === 'page' && <PageLayout page={props.entry} />}
{props.kind === 'topic' && <TopicLayout topic={props.entry} />}
{props.kind === 'post' && <PostLayout post={props.entry} topic={props.topic} />}
`;

const FILES = {
  'src/pages/index.astro': ROUTE_HOME,
  'src/pages/[...slug].astro': ROUTE_REST,
  'src/layouts/PageLayout.astro': LAYOUT_PAGE,
  'src/layouts/PostLayout.astro': LAYOUT_POST,
  'src/layouts/TopicLayout.astro': LAYOUT_TOPIC,
  'src/components/footer/Footer.astro': FOOTER,
  'src/content/topics/fixture.json': JSON.stringify({ title: 'Fixture', path: '/fixture/', description: 'A topic made for a test.' }),
  'src/content/authors/fixture-author.json': JSON.stringify({ name: 'Sam Fixture', role: 'Tester' }),
  'src/content/pages/noindex-page.json': JSON.stringify({ uri: '/private-page/', title: 'A page for nobody', seo: { description: 'Kept out of search.', robots: ['noindex'] }, sections: [] }),
  'src/content/pages/elsewhere-page.json': JSON.stringify({ uri: '/duplicate-page/', title: 'A copy of another page', seo: { description: 'Its canonical is another page.', canonical: '/fixture/' }, sections: [] }),
  'public/files/guide.pdf': '%PDF-1.4 fixture\n',
  'src/content/posts/spelling-demo.md': `---
title: Choose a color scheme for your organization
description: How to center a plan on one favorite color.
date: 2026-12-02T09:00:00Z
author: fixture-author
topic: fixture
---

Pick a favorite color. We organize the center column.

## A color in code

\`\`\`css
.a { color: red; }
\`\`\`

Use \`color\` in code. <span translate="no">color</span> and <span data-no-respell>color</span>.

Read the [guide](/fixture/#color), the [list](/blog/?page=2#top), the <a href="/files/guide.pdf">pdf</a>, the <a href="${BRITISH ? '/en-gb' : ''}/fixture/">topic page in the British copy, or in the only copy</a>, an [outside page](https://example.org/a/), or go [home](/).

<a href="/contact/" data-region-link>Contact, kept as written</a>
`,
};

/**
 * Builds the fixture and returns { dir, dist, read, cleanup }. `extra` adds or overrides files (path -> text).
 * Call cleanup() when the test ends, pass or fail.
 */
export function buildFixture(extra = {}, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-seo-'));
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    fs.cpSync(root, dir, { recursive: true, filter: (src) => !SKIP.test(path.relative(root, src).split(path.sep).join('/')) });
    fs.symlinkSync(modulesDir(), path.join(dir, 'node_modules'));
    for (const [file, text] of Object.entries({ ...FILES, ...extra })) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
    execFileSync(process.execPath, [astroBin(), 'build'], { cwd: dir, stdio: 'pipe', env: { ...process.env, ...env } });
  } catch (err) {
    cleanup();
    throw new Error(`The fixture site did not build:\n${err.stderr?.toString() || err.stdout?.toString() || err.message}`);
  }
  const dist = path.join(dir, 'dist');
  return { dir, dist, read: (p) => fs.readFileSync(path.join(dist, p), 'utf8'), exists: (p) => fs.existsSync(path.join(dist, p)), cleanup };
}
