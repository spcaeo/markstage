// The WordPress import through WPGraphQL (docs/IMPORT.md "WordPress through GraphQL"): a headless site with the REST API
// blocked still gives its entries, media and authors through GraphQL. The endpoint here is a local web site that answers
// from recorded answers (fixtures/import/wpgraphql.json, written from the plugin's documentation): no live site is ever
// read. Every request is a GET with the query in the address, never a mutation; the application password goes to the
// site only and shows in no answer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { importCommand } from '../src/import/cli.mjs';
import { checkSelection, seoHeadOf } from '../src/import/site/wp-graphql.mjs';
import { addUser, as, readFile } from './helpers.mjs';
import { FIXTURES, importServer, oldFiles } from './site-import.mjs';
import { startWebSite } from './web-site.mjs';

const recorded = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'wpgraphql.json'), 'utf8'));
const PASSWORD = 'wxyz ABCD 9876 efgh IJKL 5432';
const json = (body) => ({ type: 'application/json', body: JSON.stringify(body) });
const RULES = {
  sections: { rest: { section: 'prose', field: 'html', format: 'html' } },
  rules: [
    { match: 'ex-hero', section: 'hero', props: { heading: { from: 'heading', select: 'h1', required: true }, lead: { from: 'text', select: 'p' }, action: { from: 'link', select: '.btn' }, image: 'image' } },
    { match: 'ex-faq', section: 'faq', props: { items: { from: 'qa', question: 'h3', required: true } } },
  ],
};

describe('the WordPress import through GraphQL', () => {
  let fx, srv, site, ed;
  const asked = [];
  before(async () => {
    const routes = {};
    site = await startWebSite(routes);
    const swap = (v) => JSON.parse(JSON.stringify(v).split('https://old.example.com').join(site.base));
    const auth = `Basic ${Buffer.from(`editor:${PASSWORD.replace(/\s+/g, '')}`).toString('base64')}`;
    // the raw block markup is for someone who may edit: without the password it is null, as WPGraphQL gives it
    const forWho = (req, v) => (req.headers.authorization === auth ? v : JSON.parse(JSON.stringify(v).replace(/"rawContent":"(?:[^"\\]|\\.)*"/g, '"rawContent":null')));
    routes['/graphql'] = (req) => {
      const url = new URL(req.url, site.base);
      const query = url.searchParams.get('query') ?? '';
      const variables = JSON.parse(url.searchParams.get('variables') ?? '{}');
      asked.push({ method: req.method, query, variables });
      if (/mutation/i.test(query)) return json({ errors: [{ message: 'no mutations here' }] });
      if (query.includes('generalSettings')) return json(swap(recorded.generalSettings));
      if (query.includes('contentTypes(')) return json(swap(recorded.contentTypes));
      if (query.includes('contentNodes(')) return json(forWho(req, swap(recorded.contentNodes[variables.after ? 1 : 0])));
      if (query.includes('mediaItems(')) return json(swap(recorded.mediaItems));
      if (query.includes('users(')) return json(swap(recorded.users));
      return json({ errors: [{ message: 'Cannot query that field' }] });
    };
    Object.assign(routes, oldFiles());
    ({ fx, srv } = await importServer({ outbound: site.outbound }));
    ed = await as(srv, 'editor', { authorSlug: 'alice' });
  });
  after(async () => {
    await srv?.close();
    await site?.close();
  });
  const ask = (extra = {}) => ed.post('/import/site', { source: 'wordpress', via: 'graphql', url: site.base, user: 'editor', password: PASSWORD, seo: 'rankmath', fields: '... on Page { pageFields { contentLayout } }', mapping: { types: { post: 'posts', page: 'pages', case_study: null }, fields: { pages: { 'acf.pageFields': 'layout' } } }, rules: RULES, ...extra });

  test('the entries of every type, with their pages, are read; only GET requests with the query in the address', async () => {
    const r = await ask();
    assert.equal(r.status, 201, r.text);
    const plan = r.json.plan;
    assert.equal(plan.name.endsWith('(GraphQL)'), true);
    assert.deepEqual(plan.types.map((t) => [t.type, t.label, t.count, t.collection]), [['post', 'Posts', 1, 'posts'], ['page', 'Pages', 1, 'pages'], ['case_study', 'Case studies', 1, null]]);
    assert.deepEqual(plan.items.map((i) => [i.sourceId, i.collection, i.id]), [['page-90', 'pages', 'home'], ['post-12', 'posts', 'moving-day']]);
    assert.deepEqual(plan.counts.left, { case_study: 1 });
    assert.deepEqual([...new Set(site.calls.map((c) => c.method))], ['GET']);
    const content = asked.filter((a) => a.query.includes('contentNodes('));
    assert.deepEqual(content.map((a) => a.variables.after ?? null), [null, 'cursor-1'], 'the second page by its cursor');
    assert.match(content[0].query, /NodeWithRankMathSeo/);
    assert.match(content[0].query, /pageFields \{ contentLayout \}/);
    assert.match(content[0].query, /stati: \[PUBLISH, FUTURE, DRAFT, PENDING, PRIVATE\]/);
    const media = asked.find((a) => a.query.includes('mediaItems('));
    assert.match(media.query, /in: \["41"\]/, 'only the media the entries use');
    assert.ok(!site.hits.some((h) => h.includes(encodeURIComponent(PASSWORD)) || h.includes('wxyz')), 'the password is never in an address');
    assert.ok(!JSON.stringify(r.json).includes('wxyz'));
  });

  test('imported: the home page as sections, the SEO and the author, the post with its tags and cover', async () => {
    const r = await ask();
    assert.equal(r.status, 201, r.text);
    const run = await ed.post(`/import/${r.json.run.id}/run`, {});
    assert.equal(run.status, 202, run.text);
    await srv.app.jobs.idle();
    const home = JSON.parse(readFile(fx, 'src/content/pages/home.json'));
    assert.deepEqual(home.sections.map((s) => s.discriminant), ['hero', 'prose', 'faq']);
    assert.equal(home.sections[0].value.heading, 'Move your data');
    assert.deepEqual(home.layout, { contentLayout: 'landing' }, 'what the selection added is offered as acf.<name>: here the group pageFields, as a whole');
    assert.deepEqual(home.seo, { title: 'Move your data | Example Co', description: 'Fast and safe moves.' });
    assert.equal(home.uri, '/');
    const post = readFile(fx, 'src/content/blog/moving-day.md');
    assert.match(post, /^title: Moving day$/m);
    assert.match(post, /^ {2}- News$/m);
    assert.match(post, /^ {2}- Trucks$/m);
    assert.match(post, /Pack early\./);
    assert.doesNotMatch(post, /wp:paragraph/);
  });

  test('without the password the entries still come, as the theme shows them (no block markup, no drafts)', async () => {
    const before = asked.length;
    const r = await ask({ user: undefined, password: undefined });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.plan.items.length, 2);
    assert.ok(asked.slice(before).every((a) => !a.query.includes('mutation')));
    assert.ok(!site.calls.slice(-12).some((c) => c.method !== 'GET'));
  });

  test('what is not right is refused in plain words', async () => {
    assert.equal((await ask({ fields: 'a { b } } mutation { x }' })).status, 422);
    const bad = await ask({ fields: '{ a } mutation { b }' });
    assert.equal(bad.json.field, 'fields');
    assert.equal((await ask({ seo: 'other' })).json.field, 'seo');
    assert.equal((await ask({ via: 'soap' })).json.field, 'via');
    assert.equal((await ask({ password: undefined })).json.field, 'password');
    const refused = await ed.post('/import/site', { source: 'wordpress', via: 'graphql', url: site.base, endpoint: `${site.base}/nothing`, mapping: {} });
    assert.equal(refused.status, 422);
    assert.match(refused.json.message, /did not let us in|has no \/nothing|is not here|answered/);
    assert.ok(!asked.some((a) => /mutation/i.test(a.query)), 'no mutation was ever asked');
  });

  test('the command line: --graphql, with the selection from a file and the password from a file', async () => {
    const secret = path.join(fx.run, 'wp-password.txt');
    fs.writeFileSync(secret, `${PASSWORD}\n`);
    const fields = path.join(fx.run, 'fields.graphql');
    fs.writeFileSync(fields, '... on Page { pageFields { contentLayout } }');
    const rules = path.join(fx.run, 'rules.json');
    fs.writeFileSync(rules, JSON.stringify(RULES));
    const editor = (await addUser(srv.app, { email: 'gql-editor@example.test', role: 'editor', authorSlug: 'alice' })).email;
    const lines = [];
    const code = await importCommand(srv.app, ['wordpress', '--url', site.base, '--graphql', '--seo', 'rankmath', '--fields', fields, '--user', 'editor', '--password-file', secret, '--rules', rules, '--dry', '--as', editor], { out: (l) => lines.push(l), env: {} });
    assert.equal(code, 0);
    assert.match(lines.join('\n'), /\(GraphQL\): 1 post, 1 page, 1 case_study in WordPress\./);
  });
});

describe('what the GraphQL source reads', () => {
  test('SEO fields from either plugin\'s shape: robots, focus keywords, the share picture', () => {
    assert.deepEqual(seoHeadOf({ title: 'T', description: 'D', robots: ['noindex', 'follow'], focusKeywords: ['a', 'b'], canonicalUrl: 'https://x/', openGraph: { image: { url: 'https://x/i.png' } } }), { title: 'T', description: 'D', robots: 'noindex, follow', image: 'https://x/i.png', canonical: 'https://x/', focusKeywords: ['a', 'b'] });
    assert.deepEqual(seoHeadOf({ title: 'Y', metaDesc: 'M', metaRobotsNoindex: 'noindex', metaRobotsNofollow: 'follow', focuskw: 'one, two', opengraphImage: { sourceUrl: 'https://x/o.png' }, canonical: 'https://x/y/' }), { title: 'Y', description: 'M', robots: 'noindex, follow', image: 'https://x/o.png', canonical: 'https://x/y/', focusKeywords: ['one', 'two'] });
    assert.equal(seoHeadOf(null), null);
    assert.equal(seoHeadOf({}), null);
  });

  test('a selection is plain GraphQL: balanced, no operations, nothing that closes the entry early', () => {
    assert.equal(checkSelection('... on Page { pageFields { contentLayout } }'), '... on Page { pageFields { contentLayout } }');
    assert.equal(checkSelection(''), '');
    for (const bad of ['} } mutation { x', '{ a', 'a } {', 'query { a }', '... on Page { # c\n a }', 'a`b', 'x'.repeat(5000)]) assert.throws(() => checkSelection(bad), /GraphQL selection/, bad.slice(0, 30));
  });
});
