// The built-in list section's data (lists.mjs, lists-files.mjs, docs/SECTIONS.md): the item of an entry, the query and its
// checks, filters, sorting and limits, the live rule, and the editor's real choices. Made-up content only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { choicesOf, listsConfigOf, publicItem, queryOf, selectItems, tagCounts, underPath, withListChoices } from '../src/lists.mjs';
import { isLiveEntry, listChoicesFromFiles, listItemsFromFiles } from '../src/lists-files.mjs';
import { normalizeConfig } from '../src/site-config.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-lists-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const fm = (o) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}\n---\n\nBody.\n`;

write('src/content/posts/first.md', fm({ title: 'First post', date: '2026-01-05', author: 'ada', tags: ['news', 'guides'], excerpt: 'One', topic: 'guides', published: '2026-06-01' }));
write('src/content/posts/second.md', fm({ title: 'Second post', date: '2026-03-01', author: 'bo', tags: ['news'], excerpt: 'Two', topic: 'news', cover: '/img/b.png', published: '2026-02-01' }));
write('src/content/posts/draft.md', fm({ title: 'A draft', date: '2026-04-01', author: 'ada', draft: true }));
write('src/content/posts/later.md', fm({ title: 'Later', date: '2026-05-01', author: 'ada', publishAt: '2999-01-01T00:00:00Z' }));
write('src/content/posts/hidden.md', fm({ title: 'Hidden', date: '2026-02-01', author: 'bo', seo: { robots: 'noindex' } }));
write('src/content/pages/services.json', JSON.stringify({ title: 'Services', uri: '/services/', order: 1 }));
write('src/content/pages/consulting.json', JSON.stringify({ title: 'Consulting', uri: '/services/consulting/', order: 2 }));
write('src/content/pages/audits.json', JSON.stringify({ title: 'Audits', uri: '/services/audits/', order: 1 }));
write('src/content/pages/deep.json', JSON.stringify({ title: 'Deep', uri: '/services/audits/deep/' }));
write('src/content/authors/ada.json', JSON.stringify({ name: 'Ada Example' }));
write('src/content/authors/bo.json', JSON.stringify({ name: 'Bo Example' }));

const cfg = normalizeConfig(
  {
    lists: { kinds: ['list'] },
    authors: { dir: 'src/content/authors', collections: ['posts'] },
    collections: [
      { id: 'posts', label: 'Articles', format: 'md', dir: 'src/content/posts', hasStatus: true, url: '/blog/{id}/', group: ({ data }) => data.topic ?? null, fields: { image: 'cover' } },
      { id: 'pages', label: 'Pages', format: 'json', dir: 'src/content/pages', url: '{uri}' },
    ],
  },
  root,
);
const env = { MARKSTAGE_BUILD_TIME: '2026-12-08T00:00:00Z' };
const live = (d) => isLiveEntry(d, { env });
const pick = (q, o = {}) => selectItems(listItemsFromFiles(cfg), q, { live, collections: ['posts', 'pages'], ...o }).map((i) => i.id);

describe('the list section: the query', () => {
  test('newest first by default; drafts, scheduled and noindex entries are never listed', () => {
    assert.deepEqual(pick({ collection: 'posts' }), ['second', 'first']);
    assert.deepEqual(pick({ collection: 'posts', noindex: true }), ['second', 'hidden', 'first'], 'noindex: true lists a noindex page');
  });

  test('filters: author, tag, section (the collection’s group), where (a data key); a list is any of', () => {
    assert.deepEqual(pick({ author: 'ada' }), ['first']);
    assert.deepEqual(pick({ tag: 'NEWS' }), ['second', 'first'], 'case does not matter');
    assert.deepEqual(pick({ section: 'guides' }), ['first']);
    assert.deepEqual(pick({ where: { topic: ['news', 'guides'] } }), ['second', 'first']);
    assert.deepEqual(pick({ author: ['ada', 'bo'], tag: 'guides' }), ['first']);
  });

  test('a path prefix with depth, "{here}" (the page itself is never in its list), a field sort and a limit', () => {
    assert.deepEqual(pick({ collection: 'pages', pathPrefix: '/services/', depth: 1, sort: 'order' }), ['audits', 'consulting']);
    assert.deepEqual(pick({ collection: 'pages', pathPrefix: '{here}', sort: 'title' }, { here: '/services/' }), ['audits', 'consulting', 'deep']);
    assert.deepEqual(pick({ collection: 'pages', sort: 'title', direction: 'desc', limit: 2 }), ['services', 'deep']);
    assert.throws(() => pick({ pathPrefix: '{here}' }), /needs the page the list is on/);
  });

  test('dateField: the date sort reads this data key in place of the collection’s date; newest first still', () => {
    assert.deepEqual(pick({ collection: 'posts' }), ['second', 'first'], 'by default: the collection’s fields.date');
    assert.deepEqual(pick({ collection: 'posts', dateField: 'published' }), ['first', 'second']);
    assert.deepEqual(pick({ collection: 'posts', dateField: 'published', direction: 'asc' }), ['second', 'first']);
    assert.deepEqual(pick({ collection: 'posts', noindex: true, dateField: 'published' }), ['first', 'second', 'hidden'], 'an entry without it goes last');
    assert.throws(() => queryOf({ dateField: 'a b' }), /dateField must be a key/);
    assert.throws(() => queryOf({ dateField: 'published', sort: 'title' }), /dateField is for the date sort/);
  });

  test('includePrefix: the page at the prefix comes first, whatever the sort; on its own page too', () => {
    assert.deepEqual(pick({ collection: 'pages', pathPrefix: '/services/', includePrefix: true, sort: 'title' }), ['services', 'audits', 'consulting', 'deep']);
    assert.deepEqual(pick({ collection: 'pages', pathPrefix: '/services', includePrefix: true, depth: 1, sort: 'title', direction: 'desc' }), ['services', 'consulting', 'audits']);
    assert.deepEqual(pick({ collection: 'pages', pathPrefix: '{here}', includePrefix: true, sort: 'order', limit: 2 }, { here: '/services/' }), ['services', 'audits']);
    assert.deepEqual(pick({ collection: 'pages', pathPrefix: '{here}', sort: 'title' }, { here: '/services/' }), ['audits', 'consulting', 'deep'], 'without it: as before');
    assert.throws(() => queryOf({ includePrefix: true }), /includePrefix needs a pathPrefix/);
  });

  test('path filters: notUnder (that page and the pages under it), contains (a piece of the path), exclude (exact paths)', () => {
    assert.deepEqual(pick({ collection: 'pages', notUnder: '/services/audits/', sort: 'title' }), ['consulting', 'services']);
    assert.deepEqual(pick({ collection: 'pages', notUnder: ['/services/audits', '/services/consulting/'], sort: 'title' }), ['services']);
    assert.deepEqual(pick({ collection: 'pages', contains: 'audit', sort: 'title' }), ['audits', 'deep']);
    assert.deepEqual(pick({ collection: 'pages', contains: ['/consulting/', '/deep/'], sort: 'title' }), ['consulting', 'deep'], 'a list is any of');
    assert.deepEqual(pick({ collection: 'pages', exclude: ['/services', '/services/consulting/?x=1'], sort: 'title' }), ['audits', 'deep'], 'the last slash, a query and a hash do not matter');
    assert.deepEqual(pick({ collection: 'pages', pathPrefix: '/services/', includePrefix: true, exclude: '/services/', sort: 'title' }), ['audits', 'consulting', 'deep'], 'exclude wins over includePrefix');
    assert.throws(() => queryOf({ notUnder: 'blog' }), /notUnder must be a site path/);
    assert.throws(() => queryOf({ exclude: ['/a/', 'b'] }), /exclude must be site paths/);
  });

  test('the query is checked in plain words', () => {
    assert.throws(() => queryOf({ collection: 'nope' }, { collections: ['posts'] }), /there is no collection "nope"/);
    assert.throws(() => queryOf({ limit: 0 }), /limit must be a whole number/);
    assert.throws(() => queryOf({ direction: 'up' }), /direction must be/);
    assert.throws(() => queryOf({ pathPrefix: 'blog' }), /pathPrefix must be a site path/);
    assert.throws(() => queryOf({ where: { 'a b': 1 } }), /not a data key/);
    assert.throws(() => queryOf({ sort: 'a b' }), /sort must be/);
    assert.equal(queryOf({ limit: 5000 }).limit, 1000);
  });

  test('the item: the data contract, without private flags in what the page sees', () => {
    const second = listItemsFromFiles(cfg).find((i) => i.id === 'second');
    const shown = publicItem(second);
    assert.deepEqual(
      { ...shown, data: undefined },
      { collection: 'posts', id: 'second', title: 'Second post', url: '/blog/second/', date: '2026-03-01', modified: null, excerpt: 'Two', image: { src: '/img/b.png', alt: '' }, author: 'bo', authors: ['bo'], tags: ['news'], section: 'news', pageType: null, data: undefined },
    );
    assert.equal('noindex' in shown, false);
  });

  test('underPath: under the prefix, never the prefix page; depth counts levels', () => {
    assert.equal(underPath('/a/b/', '/a/'), true);
    assert.equal(underPath('/a/', '/a/'), false);
    assert.equal(underPath('/a/b/c/', '/a', 1), false);
    assert.equal(underPath('/ab/', '/a/'), false);
  });

  test('live: the build time, drafts, protected; the preview shows all', () => {
    assert.equal(isLiveEntry({ publishAt: '2026-12-09T00:00:00Z' }, { env }), false);
    assert.equal(isLiveEntry({ publishAt: '2026-12-07T00:00:00Z' }, { env }), true);
    assert.equal(isLiveEntry({ protected: true }, { env }), false);
    assert.equal(isLiveEntry({ draft: true }, { env: { MARKSTAGE_PREVIEW: '1' } }), true);
  });

  test('a new entry is listed by itself: the files are read again when one changes', () => {
    assert.equal(pick({ collection: 'posts' }).includes('third'), false);
    write('src/content/posts/third.md', fm({ title: 'Third', date: '2026-06-01', author: 'bo' }));
    assert.deepEqual(pick({ collection: 'posts' }), ['third', 'second', 'first']);
    fs.rmSync(path.join(root, 'src/content/posts/third.md'));
  });

  test('a big site: 20,000 entries are selected in well under a second', () => {
    const items = Array.from({ length: 20_000 }, (_, i) => ({ collection: 'posts', id: `p${i}`, title: `Post ${i}`, url: `/blog/p${i}/`, date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, tags: [`t${i % 50}`], authors: ['a'], section: null, pageType: null, data: {}, noindex: false }));
    const t = performance.now();
    const out = selectItems(items, { tag: 't3', limit: 10 });
    assert.equal(out.length, 10);
    assert.ok(performance.now() - t < 1000);
  });
});

describe('the list section: the editor’s choices', () => {
  test('the real collections, authors (by name), sections and tags', () => {
    const ch = listChoicesFromFiles(cfg);
    assert.deepEqual(ch.collection, [{ value: 'posts', label: 'Articles' }, { value: 'pages', label: 'Pages' }]);
    assert.deepEqual(ch.author, [{ value: 'ada', label: 'Ada Example' }, { value: 'bo', label: 'Bo Example' }]);
    assert.deepEqual(ch.tag.map((t) => t.value), ['guides', 'news']);
    assert.deepEqual(ch.section.map((t) => t.value), ['guides', 'news']);
  });

  test('withListChoices: the list kinds’ filter fields become dropdowns, "Any" first; other kinds and the original stay', () => {
    const descriptor = { type: 'object', fields: { sections: { type: 'array', item: { type: 'conditional', discriminant: { type: 'select' }, values: { list: { type: 'object', fields: { heading: { type: 'text' }, tag: { type: 'text', label: 'Tag' }, author: { type: 'text', label: 'Author' } } }, hero: { type: 'object', fields: { tag: { type: 'text' } } } } } } } };
    const out = withListChoices(descriptor, ['list'], choicesOf(listItemsFromFiles(cfg), { authorNames: new Map([['ada', 'Ada Example']]) }));
    const list = out.fields.sections.item.values.list.fields;
    assert.equal(list.tag.type, 'select');
    assert.deepEqual(list.tag.options[0], { label: 'Any', value: '' });
    assert.ok(list.author.options.some((o) => o.label === 'Ada Example'));
    assert.equal(list.heading.type, 'text');
    assert.equal(out.fields.sections.item.values.hero.fields.tag.type, 'text');
    assert.equal(descriptor.fields.sections.item.values.list.fields.tag.type, 'text');
  });

  test('tagCounts: most used first', () => {
    assert.deepEqual(tagCounts([{ tags: ['a', 'b'] }, { tags: ['b'] }]), [{ tag: 'b', count: 2 }, { tag: 'a', count: 1 }]);
  });

  test('the config: lists.kinds checked', () => {
    assert.deepEqual(cfg.lists, { kinds: ['list'] });
    const fail = (m) => {
      throw new Error(m);
    };
    assert.equal(listsConfigOf(undefined, fail), null);
    assert.throws(() => listsConfigOf({ kinds: ['a b'] }, fail), /lists\.kinds/);
    assert.throws(() => listsConfigOf('x', fail), /lists must be/);
  });
});
