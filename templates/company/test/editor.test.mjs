// "Prove the editor": what a site owner does in the first hour in Markstage, done against `astro dev` in a throwaway
// copy of the template and then built. A new post, the page editor's schema and its "Add section", a menu link to a
// page, and a rename of the company. Takes about a minute; the copy and the server are removed when it ends.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { copyTemplate, loadSchemas, startDev } from './editor-support.mjs';

const OLD = 'Example Co';
const NEW = 'Acme Widgets';
let site;
let dev;

before(async () => {
  site = copyTemplate((dir) => {
    // the demo's own words say "Example Co" in prose; stand-ins make "outside demo content" a plain search of dist/
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = `${d}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else if (/\.(md|json)$/.test(e.name)) fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replaceAll(OLD, 'Sample Studio'));
      }
    };
    walk(`${dir}/src/content`);
    // the rename a site owner does first: the name in the settings, and the feed's words in head.json (README, "Change these six things first")
    const settingsFile = `${dir}/src/content/settings/site.json`;
    fs.writeFileSync(settingsFile, fs.readFileSync(settingsFile, 'utf8').replace('"name": "Sample Studio"', `"name": "${NEW}"`).replace('"legalName": "Sample Studio Ltd."', `"legalName": "${NEW} Ltd."`));
    const headFile = `${dir}/src/site/head.json`;
    fs.writeFileSync(headFile, fs.readFileSync(headFile, 'utf8').replaceAll(OLD, NEW));
  });
  dev = await startDev(site.dir);
});

after(() => {
  dev?.stop();
  site?.cleanup();
});

test('renaming the company in site.json renames it everywhere outside the demo content', () => {
  site.build();
  const hits = site
    .distFiles()
    .filter((f) => f.text.includes(OLD))
    .map((f) => f.file);
  assert.deepEqual(hits, [], `the old name is still in: ${hits.slice(0, 5).join(', ')}`);
  assert.match(site.dist('rss.xml'), new RegExp(`<title>${NEW} articles</title>`));
  assert.match(site.dist('llms.txt'), new RegExp(NEW));
  assert.match(site.dist('index.html'), /<meta property="og:site_name" content="Acme Widgets"/);
});

test('the editor, llms.txt and the contact form mail are named for the company in site.json', async () => {
  const config = (await import(`${pathToFileURL(site.file('markstage.config.mjs')).href}?name=${Date.now()}`)).default;
  assert.equal(config.siteName, NEW);
});

test('a post made with "New" and only a title builds as a draft, and as a page once it is not a draft', async () => {
  const made = await dev.api('POST', 'collections/posts/entries', { title: 'First hour post' });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const fm = made.json.frontmatter;
  assert.equal(fm.draft, true);
  assert.ok(fm.topic && fm.author && fm.date, `the new post lacks what the schema needs: ${JSON.stringify(fm)}`);
  assert.match(made.json.url, /^\/[\w-]+\/first-hour-post\/$/, 'the editor shows the address the site builds');

  site.build(); // a draft that did not match the schema used to stop the build
  assert.ok(!site.distExists(`${made.json.url.slice(1)}index.html`), 'a draft is not built as a page');

  // publish it as the editor does: the body and the draft flag, in one save
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'This is the first paragraph, and it has to do as a description for search engines.' }] }] };
  const saved = await dev.api('PUT', 'collections/posts/entries/first-hour-post', { version: made.json.version, doc, frontmatter: { draft: false } });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));

  site.build(); // no description in the post: the build used to stop at its last step
  const page = site.dist(`${made.json.url.slice(1)}index.html`);
  assert.match(page, /<meta name="description" content="This is the first paragraph, and it has to do as a description for search engines\.">/);
  assert.match(page, new RegExp(`<link rel="canonical" href="[^"]*${made.json.url}">`));
});

test('the pages schema offers every section kind and every choice sections.ts allows', async () => {
  const { sections, pages } = await loadSchemas(site);
  const res = await dev.api('GET', 'collections/pages/schema');
  assert.equal(res.status, 200, 'the pages collection has no field schema');
  const entry = res.json.entry;
  const conditional = entry.fields.sections.item;

  // the kinds: the same list, in the same order
  const zodKinds = sections.SECTION_KINDS;
  assert.deepEqual(Object.keys(conditional.values), [...zodKinds]);
  assert.deepEqual(
    conditional.discriminant.options.map((o) => o.value),
    [...zodKinds],
  );

  // each kind: the same fields in the same order, of the same type, with the same choices
  const byKind = new Map(sections.section.def.options.map((o) => [o.shape.kind.def.values[0], o]));
  for (const kind of zodKinds) {
    const want = describeZod(byKind.get(kind));
    delete want.fields.kind;
    sameShape(describeField(conditional.values[kind]), want, `the "${kind}" section in markstage/page-fields.mjs says something else than src/lib/schema/sections.ts`);
  }

  // the page's own fields (the ones the editor shows)
  const page = describeZod(pages.page);
  assert.deepEqual(Object.keys(entry.fields), Object.keys(page.fields), 'a page field is in one schema and not the other');
  for (const key of ['title', 'seo', 'summary', 'order']) sameShape(describeField(entry.fields[key]), page.fields[key], `page field "${key}"`);

  // an icon is a choice from the files in src/icons/, and a layout or background is a choice, not free text
  const icons = fs.readdirSync(site.file('src/icons')).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)).sort();
  const cardIcon = conditional.values.cards.fields.items.item.fields.icon;
  assert.equal(cardIcon.type, 'select');
  assert.deepEqual(cardIcon.options.map((o) => o.value).filter(Boolean), icons);
  for (const kind of zodKinds) for (const key of ['variant', 'surface']) if (conditional.values[kind].fields[key]) assert.equal(conditional.values[kind].fields[key].type, 'select', `${kind}.${key} is free text`);
});

test('a section the page does not have can be added the way the editor adds it, saved and built', async () => {
  const before = await dev.api('GET', 'collections/pages/entries/privacy');
  assert.equal(before.status, 200);
  const kinds = new Set((site.json('src/content/pages/privacy.json').sections ?? []).map((s) => s.discriminant));
  assert.ok(!kinds.has('timeline') && !kinds.has('cards'), 'the demo page should lack these kinds');

  // the editor inserts { discriminant, value: <every field at its default> } at the end of "sections"
  const schema = (await dev.api('GET', 'collections/pages/schema')).json.entry;
  const { defaultValue } = await import('@markstage/core/json');
  let version = before.json.version;
  const count = site.json('src/content/pages/privacy.json').sections.length;
  for (const [i, kind] of ['timeline', 'cards', 'faq'].entries()) {
    const value = defaultValue(schema.fields.sections.item, kind);
    const saved = await dev.api('PUT', 'collections/pages/entries/privacy', { version, changes: [{ op: 'insert', path: 'sections', index: count + i, value }] });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    version = saved.json.version;
  }
  const after = site.json('src/content/pages/privacy.json').sections;
  assert.deepEqual(after.slice(count).map((s) => s.discriminant), ['timeline', 'cards', 'faq']);

  // a choice is a choice: the editor writes "Automatic" as "", and the build reads it as not set
  assert.equal(after[count + 1].value.variant, '');
  site.build();
  assert.match(site.dist('privacy/index.html'), /data-kind="timeline"/);
  assert.match(site.dist('privacy/index.html'), /data-kind="cards"/);
});

test('a value outside a choice is refused by the build, so the editor must offer only the choices', () => {
  const file = 'src/content/pages/privacy.json';
  const page = site.json(file);
  page.sections[0].discriminant = 'hero';
  page.sections[0].value = { heading: 'Hello', variant: 'wide' };
  site.write(file, `${JSON.stringify(page, null, 2)}\n`);
  assert.throws(() => site.build(), /variant/);
  page.sections[0].value.variant = 'stack';
  site.write(file, `${JSON.stringify(page, null, 2)}\n`);
  site.build();
});

test('a menu item with "entry" links to that page; a missing entry stops the build', () => {
  const file = 'src/content/navigation/main.json';
  const menus = site.json(file);
  menus.primary.push({ label: 'Talk to us', entry: 'pages/contact' }, { label: 'Our guides', entry: 'topics/guides' }, { label: 'Just a heading' });
  site.write(file, `${JSON.stringify(menus, null, 2)}\n`);
  site.build();
  const home = site.dist('index.html');
  assert.match(home, /<a class="sitehead__link"[^>]*href="\/contact\/"[^>]*>Talk to us<\/a>/);
  assert.match(home, /<a class="sitehead__link"[^>]*href="\/guides\/"[^>]*>Our guides<\/a>/);
  assert.match(home, /<span class="sitehead__link"[^>]*>Just a heading<\/span>/, 'an item with neither is a heading, not a link with no address');
  assert.match(site.dist('en-gb/index.html'), /href="\/en-gb\/contact\/"[^>]*>Talk to us</, 'the regional copy re-links it');

  // the highlight key is `section` (a post lights "Blog"); `entry` is only a link
  assert.equal(menus.primary.find((i) => i.label === 'Blog').section, 'blog');
  assert.match(site.dist('guides/article-style-guide/index.html'), /class="sitehead__link is-current"[^>]*href="\/blog\/"/);

  menus.primary.push({ label: 'Gone', entry: 'pages/does-not-exist' });
  site.write(file, `${JSON.stringify(menus, null, 2)}\n`);
  assert.throws(() => site.build(), /"Gone".*pages\/does-not-exist.*does not exist/s);
});

// ---- reading a schema as plain, comparable data -----------------------------------------------------------------------

const SKIP = { skip: true };

/** A zod schema as { type, fields | item | choices }: optional, default and "not set" wrappers are looked through. */
function describeZod(schema) {
  const def = schema._zod.def;
  switch (def.type) {
    case 'optional':
    case 'default':
    case 'nullable':
    case 'readonly':
      return describeZod(def.innerType);
    case 'pipe':
      return describeZod(def.out);
    case 'object':
      return { type: 'object', fields: Object.fromEntries(Object.entries(def.shape).map(([k, v]) => [k, describeZod(v)])) };
    case 'array':
      return { type: 'array', item: describeZod(def.element) };
    case 'enum':
      return { type: 'choice', choices: Object.values(def.entries).sort() };
    case 'string':
      return { type: 'string' };
    case 'number':
      return { type: 'number' };
    case 'boolean':
      return { type: 'boolean' };
    case 'literal':
      return { type: 'literal' };
    default:
      return SKIP; // a date, a union: shown by the editor as it is stored
  }
}

/** A field of Markstage's schema in the same shape. A choice written "Automatic" ("") is the build's "not set". */
function describeField(f) {
  switch (f.type) {
    case 'object':
      return { type: 'object', fields: Object.fromEntries(Object.entries(f.fields).map(([k, v]) => [k, describeField(v)])) };
    case 'array':
      return { type: 'array', item: describeField(f.item) };
    case 'select':
      // an icon is a free string for the build and a choice among the icon files for the editor (checked separately)
      return { type: 'choice', choices: f.options.map((o) => o.value).filter(Boolean).sort(), ...(f.label === 'Icon' ? { icon: true } : {}) };
    case 'checkbox':
      return { type: 'boolean' };
    case 'number':
      return { type: 'number' };
    case 'text':
    case 'url':
    case 'relationship':
      return { type: 'string' };
    default:
      return SKIP; // ignored, custom
  }
}

// The two trees side by side. A field either side marks "not compared" (SKIP); an icon select stands for the build's
// string. Rewrites both so assert.deepEqual can compare what is left.
const settle = (build, editor) => {
  if (build?.skip || editor?.skip) return [SKIP, SKIP];
  if (build?.type === 'string' && editor?.type === 'choice' && editor.icon) return [build, { type: 'string' }];
  if (build?.type === 'object' && editor?.type === 'object') {
    const keys = [...new Set([...Object.keys(build.fields), ...Object.keys(editor.fields)])];
    const fb = {};
    const fe = {};
    for (const k of keys) [fb[k], fe[k]] = k in build.fields && k in editor.fields ? settle(build.fields[k], editor.fields[k]) : [build.fields[k], editor.fields[k]];
    return [{ ...build, fields: fb }, { ...editor, fields: fe }];
  }
  if (build?.type === 'array' && editor?.type === 'array') {
    const [ib, ie] = settle(build.item, editor.item);
    return [{ ...build, item: ib }, { ...editor, item: ie }];
  }
  return [build, editor];
};

/** The order of every object's keys, nested, since deepEqual cannot see it (the order is the order in the file). */
const orderOf = (t) => (t?.type === 'object' ? [Object.keys(t.fields), ...Object.values(t.fields).map(orderOf)] : t?.type === 'array' ? orderOf(t.item) : null);

/** The editor's field equals what the build accepts: same keys in the same order, same types, same choices. */
function sameShape(editor, build, message) {
  const [b, e] = settle(build, editor);
  assert.deepEqual(orderOf(e), orderOf(b), `${message}: the fields are in another order`);
  assert.deepEqual(e, b, message);
}
