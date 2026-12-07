// Every internal link in the built pages points at a page (or a file) that was built, and the build's own checks
// catch the ways a link, an hreflang set, a heading or a title goes wrong. The site is checked as built; the checks
// are checked on small sites made here, with one fault each.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { checkSite, internalTarget, policyProblems } from '../src/lib/seo/check.mjs';
import { scriptHash } from '../src/lib/seo/scan.mjs';
import { buildSite, dist, distHas, readDist } from './seo-support/site.mjs';

describe('the built site', () => {
  let pages;
  before(() => {
    pages = buildSite();
  });

  test('every internal link points at a page or a file in the build', () => {
    const built = new Set(pages.filter((p) => !p.redirect).map((p) => p.path));
    let checked = 0;
    for (const p of pages.filter((x) => !x.redirect)) {
      const body = readDist(p.file).replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, '');
      for (const [, href] of body.matchAll(/<a\b[^>]*?\shref="([^"]*)"/gi)) {
        const url = href.replace(/&amp;/g, '&');
        if (!url.startsWith('/') || url.startsWith('//')) continue;
        const target = url.replace(/[?#].*$/, '');
        checked += 1;
        if (/\.[a-z0-9]{1,8}$/i.test(target)) assert.ok(distHas(target.slice(1)), `${p.path}: ${url} is not a file in the build`);
        else assert.ok(built.has(target), `${p.path}: ${url} is not a built page`);
      }
    }
    assert.ok(checked > 20, 'the pages have links to check');
  });

  test("the build's own checks find nothing wrong", () => {
    assert.deepEqual(checkSite(dist, pages), []);
  });
});

/** A small site in a temporary folder: { 'path/index.html': page options }. */
function miniSite(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-links-'));
  for (const [file, o] of Object.entries(files)) {
    const url = (p) => `https://www.example.com${p}`;
    const html = o.raw ?? `<!doctype html><html lang="en"><head><title>${o.title ?? file}</title>${o.description === null ? '' : `<meta name="description" content="${o.description ?? 'd'}">`}${o.robots ? `<meta name="robots" content="${o.robots}">` : ''}<link rel="canonical" href="${url(o.canonical ?? `/${file.replace(/(^|\/)index\.html$/, '$1')}`)}">${(o.hreflang ?? []).map(([l, p]) => `<link rel="alternate" hreflang="${l}" href="${url(p)}">`).join('')}</head><body>${'<h1>x</h1>'.repeat(o.h1 ?? 1)}${(o.links ?? []).map((l) => `<a href="${l}">l</a>`).join('')}</body></html>`;
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), html);
  }
  return dir;
}

describe('the build checks, one fault at a time', () => {
  const made = [];
  const problems = (files, extraFiles = {}) => {
    const dir = miniSite(files);
    made.push(dir);
    for (const [f, text] of Object.entries(extraFiles)) fs.writeFileSync(path.join(dir, f), text);
    return checkSite(dir);
  };
  after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

  const pair = { hreflang: [['en-US', '/a/'], ['en-GB', '/en-gb/a/'], ['x-default', '/a/']] };
  const sound = { 'a/index.html': { ...pair, links: ['/b/', '/b/#x', '/b/?q=1', 'https://elsewhere.example.org/', 'mailto:a@example.org', '#top'] }, 'en-gb/a/index.html': pair, 'b/index.html': { title: 'B' } };

  test('a sound small site has no problems', () => {
    assert.deepEqual(problems(sound), []);
    assert.deepEqual(problems({ ...sound, 'a/index.html': { ...pair, links: ['/logo.svg'] } }, { 'logo.svg': '<svg/>' }), [], 'a link to a file that is in the build');
  });
  test('a link to a page that was not built is named', () => {
    assert.match(problems({ ...sound, 'a/index.html': { ...pair, links: ['/missing/'] } })[0], /\/a\/: links to \/missing\/, which is not a built page/);
  });
  test('a link without its closing slash, to a missing file, or to a redirect is named', () => {
    assert.match(problems({ ...sound, 'a/index.html': { ...pair, links: ['/b'] } }).join('\n'), /without the closing "\/"/);
    assert.match(problems({ ...sound, 'a/index.html': { ...pair, links: ['/nofile.pdf'] } }).join('\n'), /\/nofile\.pdf, which is not a file in the build/);
    const moved = { ...sound, 'old/index.html': { raw: '<!doctype html><title>Redirecting</title><meta http-equiv="refresh" content="0;url=/b/">' }, 'a/index.html': { ...pair, links: ['/old/'] } };
    assert.match(problems(moved).join('\n'), /links to \/old\/, which only redirects/);
  });
  test('two h1, a missing title or description, and a shared title are named; a noindex page is not held to the last two', () => {
    assert.match(problems({ ...sound, 'b/index.html': { h1: 2 } }).join('\n'), /\/b\/: 2 h1 headings/);
    assert.match(problems({ ...sound, 'b/index.html': { description: null } }).join('\n'), /\/b\/: no description/);
    assert.match(problems({ ...sound, 'b/index.html': { description: null, robots: 'noindex' } }).join('\n') || 'none', /none/);
    assert.match(problems({ ...sound, 'c/index.html': { title: 'B' } }).join('\n'), /share the title "B"/);
  });
  test('an hreflang alternate that was not built, is noindex, is canonical elsewhere, or does not link back is named', () => {
    assert.match(problems({ 'a/index.html': pair }).join('\n'), /hreflang en-GB names .*\/en-gb\/a\/, which was not built/);
    assert.match(problems({ 'a/index.html': pair, 'en-gb/a/index.html': { ...pair, robots: 'noindex' } }).join('\n'), /which is noindex/);
    assert.match(problems({ 'a/index.html': pair, 'en-gb/a/index.html': { ...pair, canonical: '/a/' } }).join('\n'), /whose canonical is another address/);
    assert.match(problems({ 'a/index.html': pair, 'en-gb/a/index.html': { hreflang: [['en-GB', '/en-gb/a/']] } }).join('\n'), /does not list \/a\/ back/);
    assert.match(problems({ 'a/index.html': pair, 'en-gb/a/index.html': { hreflang: [['en-US', '/a/'], ['en-GB', '/en-gb/a/'], ['fr', '/en-gb/a/']] } }).join('\n'), /different hreflang set|does not list/);
  });
  test('internalTarget reads only links into this site', () => {
    assert.equal(internalTarget('/a/?x=1#y'), '/a/');
    assert.equal(internalTarget('https://www.example.com/a/#y'), '/a/');
    for (const none of ['#x', 'mailto:a@example.org', 'tel:1', 'javascript:void(0)', '//cdn.example.org/x', 'https://other.example.org/a/', 'relative/page', '']) assert.equal(internalTarget(none), null, none);
  });
});

describe('the security policy check', () => {
  const page = (scripts, handlers = 0) => ({ path: '/p/', redirect: false, inlineScripts: scripts.map(scriptHash), eventHandlers: handlers });
  const csp = (src) => `/*\n  Content-Security-Policy: default-src 'self'; script-src ${src}\n`;
  test('an inline script needs its hash; a file script needs nothing; no policy means no check', () => {
    assert.deepEqual(policyProblems([page(['a=1'])], csp(`'self' ${scriptHash('a=1')}`)), []);
    assert.match(policyProblems([page(['a=1'])], csp("'self'"))[0], new RegExp(`add ${scriptHash('a=1').replace(/[+/=]/g, '\\$&')} to its script-src`));
    assert.deepEqual(policyProblems([page([])], csp("'self'")), []);
    assert.deepEqual(policyProblems([page(['a=1'])], ''), []);
    assert.deepEqual(policyProblems([page(['a=1'])], csp("'self' 'unsafe-inline'")), []);
  });
  test('an inline event handler is named, and each script once', () => {
    assert.match(policyProblems([page([], 2)], csp("'self'"))[0], /2 elements have an inline event handler/);
    assert.equal(policyProblems([page(['a=1']), page(['a=1'])], csp("'self'")).length, 1);
  });
});
