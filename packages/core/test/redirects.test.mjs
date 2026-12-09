// The built-in redirects store (core/src/redirects-*.mjs): reading and writing the file, chains followed for the files the
// build writes, the three outputs, and the import of Rank Math / Redirection CSV exports and the old-id list.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addToStore, buildRules, spreadLocales, importCsv, importIds, netlifyText, nginxText, parseCsv, parseStore, phpSources, refreshFile, refreshPage, removeFromStore, statusIn, storeText } from '../src/redirects.mjs';

const SITE = 'https://www.example.com';

test('the file is read: good rows kept, each bad row named in plain words, a repeated old address kept once', () => {
  const { redirects, issues } = parseStore(JSON.stringify({ redirects: [{ from: '/a/', to: '/b/' }, { from: '/c/', to: 'https://other.example/x', status: 302 }, { from: 'a', to: '/b/' }, { from: '/d/', to: '/e/', status: 200 }, { from: '/a', to: '/z/' }, { from: '/?p=12', to: '/b/' }, { to: '/x/' }] }));
  assert.deepEqual(redirects, [{ from: '/a/', to: '/b/' }, { from: '/c/', to: 'https://other.example/x', status: 302 }, { from: '/?p=12', to: '/b/' }]);
  assert.equal(issues.length, 4);
  assert.match(issues[0], /Redirect 3 \(a\): Start with one \//);
  assert.match(issues[1], /status is one of 301, 302, 303, 307, 308/);
  assert.match(issues[2], /redirected twice/);
  assert.deepEqual(parseStore(null), { redirects: [], issues: [] });
  assert.match(parseStore('{ nope').issues[0], /not valid JSON/);
  assert.match(parseStore('{"x":1}').issues[0], /must be/);
});

test('the file is written one redirect to a line, paths in order then the old ids; add changes a new address and keeps the status; remove takes by address', () => {
  const list = addToStore([{ from: '/?p=2', to: '/n/' }, { from: '/b/', to: '/x/', status: 302 }], [{ from: '/a/', to: '/y/' }, { from: '/b', to: '/z/' }]);
  assert.deepEqual(list, [{ from: '/?p=2', to: '/n/' }, { from: '/b/', to: '/z/', status: 302 }, { from: '/a/', to: '/y/' }]);
  assert.equal(storeText(list), '{\n  "redirects": [\n    {"from":"/a/","to":"/y/"},\n    {"from":"/b/","to":"/z/","status":302},\n    {"from":"/?p=2","to":"/n/"}\n  ]\n}\n');
  assert.equal(storeText([]), '{\n  "redirects": []\n}\n');
  assert.deepEqual(removeFromStore(list, ['/b']), [{ from: '/?p=2', to: '/n/' }, { from: '/a/', to: '/y/' }]);
  assert.deepEqual(parseStore(storeText(list)).redirects.map((r) => r.from).sort(), ['/?p=2', '/a/', '/b/']);
});

test('a chain is followed to its end for the files; a loop is left out and named', () => {
  const { rules, chains, loops } = buildRules([{ from: '/a/', to: '/b/' }, { from: '/b/', to: '/c/' }, { from: '/c/', to: '/final/' }, { from: '/x/', to: '/y/' }, { from: '/y/', to: '/x/' }, { from: '/s/', to: `${SITE}/s/` }], { origin: SITE });
  assert.deepEqual(rules.map((r) => [r.from, r.to]), [['/a/', '/final/'], ['/b/', '/final/'], ['/c/', '/final/']]);
  assert.equal(chains, 2);
  assert.deepEqual(loops, [['/x/', '/y/'], ['/y/', '/x/'], ['/s/', `${SITE}/s/`]]);
});

test('_redirects: both slash forms, a file as it is, an old id with its query, the status last', () => {
  const rules = [{ from: '/old/', to: '/new/', status: 301 }, { from: '/guide.html', to: '/guide/', status: 302 }, { from: '/?p=12', to: '/n/', status: 301 }];
  assert.equal(netlifyText(rules), '/old/        /new/ 301\n/old         /new/ 301\n/guide.html  /guide/ 302\n/ p=12       /n/ 301\n');
  assert.equal(netlifyText([]), '');
});

test('nginx: one map per status keyed on the whole request, and one for the address whatever its status; a path matches with any query', () => {
  const text = nginxText([{ from: '/old/', to: '/new/$x', status: 301 }, { from: '/guide.html', to: 'https://other.example/?a=1', status: 302 }, { from: '/?p=12', to: '/n/', status: 301 }]);
  assert.match(text, /map \$request_uri \$ms_redirect_to \{\n  default "";\n  "~\^\/old\/\?\(\\\\\?\.\*\)\?\$" "\/new\/%24x";/);
  assert.match(text, /"~\^\/guide\\\\\.html\(\\\\\?\.\*\)\?\$" "https:\/\/other\.example\/\?a=1";/);
  assert.match(text, /"~\^\/\\\\\?p=12\$" "\/n\/";/);
  assert.match(text, /map \$request_uri \$ms_redirect_302 \{\n  default "";\n  "~\^\/guide\\\\\.html\(\\\\\?\.\*\)\?\$" "https:\/\/other\.example\/\?a=1";\n\}/);
  assert.match(text, /map \$request_uri \$ms_redirect_301 \{\n  default "";\n  "~\^\/old\/\?\(\\\\\?\.\*\)\?\$" "\/new\/%24x";\n  "~\^\/\\\\\?p=12\$" "\/n\/";\n\}/);
  assert.match(text, /map \$request_uri \$ms_redirect_308 \{\n  default "";\n\}/);
  assert.doesNotMatch(text, /ms_redirect_code/);
});

test('a refresh page names the new address three ways; its file is the old path’s folder, never for an id, a file or the home page', () => {
  const html = refreshPage({ to: '/new/?a=1&b=2', siteUrl: `${SITE}/` });
  assert.match(html, /<meta http-equiv="refresh" content="0; url=https:\/\/www\.example\.com\/new\/\?a=1&amp;b=2">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.example\.com\/new\/\?a=1&amp;b=2">/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.equal(refreshFile('/old/page/'), 'old/page/index.html');
  assert.equal(refreshFile('/old'), 'old/index.html');
  for (const none of ['/?p=1', '/a.pdf', '/']) assert.equal(refreshFile(none), null);
  assert.match(refreshPage({ to: 'https://x.org/y', siteUrl: SITE }), /url=https:\/\/x\.org\/y/);
});

test('a CSV is read with quotes, doubled quotes, line breaks inside quotes and the delimiter it uses', () => {
  assert.deepEqual(parseCsv('a,b\n"x, y","say ""hi"""\n'), [['a', 'b'], ['x, y', 'say "hi"']]);
  assert.deepEqual(parseCsv('a;b\r\n1;"two\nlines"\r\n'), [['a', 'b'], ['1', 'two\nlines']]);
  assert.deepEqual(parseCsv('﻿a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
});

test('Rank Math keeps its sources as a PHP list: the pattern and how it matches are read out', () => {
  assert.deepEqual(phpSources('a:1:{i:0;a:3:{s:7:"pattern";s:8:"/old-url";s:10:"comparison";s:5:"exact";s:6:"ignore";s:0:"";}}'), [{ pattern: '/old-url', comparison: 'exact' }]);
  assert.deepEqual(phpSources('a:2:{i:0;a:2:{s:7:"pattern";s:2:"/a";s:10:"comparison";s:5:"exact";}i:1;a:2:{s:7:"pattern";s:2:"/b";s:10:"comparison";s:8:"contains";}}'), [{ pattern: '/a', comparison: 'exact' }, { pattern: '/b', comparison: 'contains' }]);
  assert.deepEqual(phpSources('/plain'), [{ pattern: '/plain', comparison: 'exact' }]);
});

test('a Redirection export: paths and full addresses on the site become redirects; patterns, off rows and other sites are named, not dropped', () => {
  const csv = [
    'source,target,regex,code,type,hits,title,status',
    '/old-a/,/new-a/,0,301,url,5,,enabled',
    `${SITE}/old-b,${SITE}/new-b/,0,302,url,0,,enabled`,
    '/blog/(.*),/news/$1,1,301,url,0,,enabled',
    '/off/,/x/,0,301,url,0,,disabled',
    'https://elsewhere.example/p,/x/,0,301,url,0,,enabled',
    '/gone/,,0,410,url,0,,enabled',
    '/café/,/cafe/,0,301,url,0,,enabled',
  ].join('\n');
  const { redirects, skipped, issues } = importCsv(csv, { origin: SITE });
  assert.deepEqual(issues, []);
  assert.deepEqual(redirects, [{ from: '/old-a/', to: '/new-a/' }, { from: '/old-b', to: '/new-b/', status: 302 }, { from: '/caf%C3%A9/', to: '/cafe/' }]);
  assert.deepEqual(skipped.map((s) => [s.row, s.from]), [[4, '/blog/(.*)'], [5, '/off/'], [6, 'https://elsewhere.example/p'], [7, '/gone/']]);
  assert.match(skipped[0].why, /pattern/);
  assert.match(skipped[1].why, /switched off/);
  assert.match(skipped[3].why, /410/);
});

test('a Rank Math export: the serialized sources, only exact matches; a file with no usable columns is refused in words', () => {
  const src = (p, c) => `a:1:{i:0;a:2:{s:7:"pattern";s:${p.length}:"${p}";s:10:"comparison";s:${c.length}:"${c}";}}`;
  const csv = ['id,sources,url_to,header_code,hits,status', `1,"${src('old', 'exact').replace(/"/g, '""')}",/new/,301,0,active`, `2,"${src('/prefix', 'start').replace(/"/g, '""')}",/x/,301,0,active`].join('\n');
  const { redirects, skipped } = importCsv(csv, { origin: SITE });
  assert.deepEqual(redirects, [{ from: '/old', to: '/new/' }]);
  assert.equal(skipped.length, 1);
  assert.match(skipped[0].why, /“start”/);
  assert.match(importCsv('a,b\n1,2', { origin: SITE }).issues[0], /names no old-address column/);
  assert.match(importCsv('source,target', { origin: SITE }).issues[0], /no rows/);
});

test('the importer’s old-id list becomes /?p= redirects, with its paths; a bad id or address is named', () => {
  const { redirects, skipped } = importIds({ ids: { p: { 12: '/new/', x: '/y/' }, page_id: { 7: '/about/' }, attachment_id: { 3: 'nope' } }, paths: { '/old/': '/new/' } });
  assert.deepEqual(redirects, [{ from: '/?p=12', to: '/new/' }, { from: '/?page_id=7', to: '/about/' }, { from: '/old/', to: '/new/' }]);
  assert.deepEqual(skipped.map((s) => s.from), ['/?p=x', '/?attachment_id=3']);
  assert.match(importIds({}).issues[0], /no old ids/);
});

test('spreadLocales: the root copy’s redirects are written again under each named copy; rows already there and other sites are left alone', () => {
  const locales = { list: [{ code: 'en-US', prefix: '' }, { code: 'en-GB', prefix: '/en-gb' }, { code: 'fr', prefix: '/fr' }] };
  const list = [{ from: '/old/', to: '/new/' }, { from: '/away/', to: 'https://other.example/x', status: 302 }, { from: '/en-gb/own/', to: '/en-gb/there/' }, { from: '/?p=3', to: '/new/' }, { from: '/en-gb/old/', to: '/en-gb/elsewhere/' }];
  const out = spreadLocales(list, locales, ['en-GB']);
  assert.deepEqual(out.slice(list.length), [{ from: '/en-gb/away/', to: 'https://other.example/x', status: 302 }], 'the copy already has /old/ (its own row wins); no id address is spread; a prefix is not added twice');
  assert.equal(spreadLocales(list, locales, []), list);
  assert.equal(spreadLocales(list, null, ['en-GB']), list);
  assert.deepEqual(spreadLocales([{ from: '/a/', to: '/b/' }], locales, ['en-GB', 'fr']).map((r) => r.from), ['/a/', '/en-gb/a/', '/fr/a/']);
});

test('a WPGraphQL export: REDIRECT_301/302/307/308 are redirects, a 410 or a 451 is named as gone, sources may be JSON', () => {
  const csv = [
    'id,sources,destination,type,status',
    '1,/old-a,/new-a/,REDIRECT_301,ACTIVE',
    `2,"[{""pattern"":""/old-b"",""comparison"":""EXACT""}]",${SITE}/new-b/,REDIRECT_302,ACTIVE`,
    '3,/old-c,/new-c/,REDIRECT_307,ACTIVE',
    '4,/old-d,/new-d/,REDIRECT_308,ACTIVE',
    '5,/removed/,,CONTENT_DELETED_410,ACTIVE',
    '6,/legal/,,UNAVAILABLE_451,ACTIVE',
    '7,/off/,/x/,REDIRECT_301,INACTIVE',
    '8,"[{""pattern"":""/pre"",""comparison"":""START""}]",/y/,REDIRECT_301,ACTIVE',
  ].join('\n');
  const { redirects, skipped, issues } = importCsv(csv, { origin: SITE });
  assert.deepEqual(issues, []);
  assert.deepEqual(redirects, [{ from: '/old-a', to: '/new-a/' }, { from: '/old-b', to: '/new-b/', status: 302 }, { from: '/old-c', to: '/new-c/', status: 307 }, { from: '/old-d', to: '/new-d/', status: 308 }]);
  assert.deepEqual(skipped.map((x) => [x.row, x.from, x.gone]), [[6, '/removed/', 410], [7, '/legal/', 451], [8, '/off/', undefined], [9, '/pre', undefined]]);
  assert.match(skipped[0].why, /It is a 410 \(gone\): the page was taken away, not moved/);
  assert.match(skipped[1].why, /451/);
  assert.match(skipped[3].why, /“start”/);
});

test('a type cell is read by the number in it; a word with no number (Redirection’s "url") is a plain redirect; anything else is named', () => {
  assert.equal(statusIn('REDIRECT_301'), 301);
  assert.equal(statusIn('301 Moved Permanently'), 301);
  assert.equal(statusIn(' 410 '), 410);
  assert.equal(statusIn('url'), null);
  assert.equal(statusIn('12345'), null);
  const one = (type, code = '') => importCsv(`source,target,type${code ? ',code' : ''}\n/a/,/b/,${type}${code ? `,${code}` : ''}`, { origin: SITE });
  assert.deepEqual(one('url').redirects, [{ from: '/a/', to: '/b/' }]);
  assert.deepEqual(one('url', '302').redirects, [{ from: '/a/', to: '/b/', status: 302 }], 'the code column wins over the type word');
  assert.match(one('error').skipped[0].why, /Its type is error, which is not a redirect/);
  assert.match(one('REDIRECT_304').skipped[0].why, /304, not a redirect Markstage stores \(301, 302, 303, 307, 308\)/);
  assert.match(one('200').skipped[0].why, /Its type is 200/);
  assert.deepEqual(phpSources('["/x", {"url":"/y"}]'), [{ pattern: '/x', comparison: 'exact' }, { pattern: '/y', comparison: 'exact' }]);
  assert.deepEqual(phpSources('[not json'), [{ pattern: '[not json', comparison: 'exact' }]);
});

test('a CSV built from WPGraphQL’s Rank Math fields: COMPARISON:pattern sources joined by " ; ", no leading slash, a full target', () => {
  assert.deepEqual(phpSources('EXACT:old-a/ ; EXACT:old-b/ ; CONTAINS:promo'), [
    { pattern: 'old-a/', comparison: 'exact' },
    { pattern: 'old-b/', comparison: 'exact' },
    { pattern: 'promo', comparison: 'contains' },
  ]);
  // a path that only has a colon in it is still one plain path
  assert.deepEqual(phpSources('/time:12/'), [{ pattern: '/time:12/', comparison: 'exact' }]);
  const csv = [
    'id,status,type,sources,to',
    `207,ACTIVE,REDIRECT_301,EXACT:healthcare-app-development/offshore/,${SITE}/healthcare-software-development/offshore/`,
    `208,ACTIVE,REDIRECT_302,EXACT:one/ ; EXACT:two/,${SITE}/both/`,
    `209,INACTIVE,REDIRECT_301,EXACT:off/,${SITE}/x/`,
    `210,ACTIVE,REDIRECT_301,REGEX:^old-(.*)$,${SITE}/y/`,
  ].join('\n');
  const { redirects, skipped, issues } = importCsv(csv, { origin: SITE });
  assert.deepEqual(issues, []);
  assert.deepEqual(redirects, [
    { from: '/healthcare-app-development/offshore/', to: '/healthcare-software-development/offshore/' },
    { from: '/one/', to: '/both/', status: 302 },
    { from: '/two/', to: '/both/', status: 302 },
  ]);
  assert.deepEqual(skipped.map((x) => [x.row, x.from]), [[4, 'off/'], [5, '^old-(.*)$']]);
});
