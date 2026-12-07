// A company's own names are never respelled by a regional copy. A made-up company "Color Lab" and a person "Casey
// Center" would become "Colour Lab" and "Casey Centre" on the British copy if a component let its words through; each
// name is marked translate="no" (src/lib/locale/text.mjs leaves those alone). The words around them are still
// respelled: the control line says "favorite color" and must read "favourite colour" on the British copy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { needBritish } from './copies.mjs';
import { buildCopy } from './throwaway.mjs';

const json = (dir, file, edit) => {
  const full = path.join(dir, file);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  edit(data);
  fs.writeFileSync(full, JSON.stringify(data, null, 2));
};

let copy;
before(() => {
  if (needBritish) return; // the tests below are skipped: nothing to build
  copy = buildCopy((dir) => {
    json(dir, 'src/content/settings/site.json', (s) => {
      s.name = 'Color Lab';
      s.legalName = 'Color Lab Center Ltd.';
      s.booking.host = 'casey-center';
      s.social = [{ label: 'LinkedIn', href: 'https://social.example.com/color-lab' }];
    });
    fs.writeFileSync(path.join(dir, 'src/content/authors/casey-center.json'), JSON.stringify({ name: 'Casey Center', role: 'Founder', bio: 'Casey writes about work.', sameAs: [], featured: [] }));
    json(dir, 'src/content/pages/home.json', (home) => {
      const logos = home.sections.find((s) => s.discriminant === 'logos').value;
      logos.items[0].name = 'Center Point';
      const quotes = home.sections.find((s) => s.discriminant === 'testimonials').value.quotes;
      quotes[0].name = 'Robin Color';
      quotes[0].company = 'Color Center Works';
      quotes[1].name = 'Sam Center';
      quotes[1].company = 'Center Point';
      home.sections.find((s) => s.discriminant === 'hero').value.lead = '<p>Pick a favorite color for the center of your plan.</p>';
    });
    fs.writeFileSync(
      path.join(dir, 'src/content/posts/color-plan.md'),
      '---\ntitle: A color plan\ndescription: A short plan.\ndate: 2026-12-02T09:00:00Z\nauthor: casey-center\ntopic: guides\n---\n\nA plan.\n\n## A heading\n\nMore.\n',
    );
  });
});
after(() => copy?.cleanup());

/** The visible text and the spoken attributes of a built page: tags out, attribute values in. */
function words(html) {
  const spoken = [...html.matchAll(/\s(?:alt|aria-label|title)="([^"]*)"/g)].map((m) => m[1]);
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ');
  return `${text} ${spoken.join(' ')}`.replace(/&amp;/g, '&').replace(/\s+/g, ' ');
}

test('the control: ordinary words are respelled on the British copy', { skip: needBritish }, () => {
  const home = words(copy.read('en-gb/index.html'));
  assert.match(home, /favourite colour for the centre of your plan/);
  assert.match(words(copy.read('index.html')), /favorite color for the center of your plan/);
});

test('the British copy leaves the company name, legal name and social label as written', { skip: needBritish }, () => {
  const home = words(copy.read('en-gb/index.html'));
  assert.match(home, /Color Lab/, 'the logo and the footer say Color Lab');
  assert.match(home, /© \d{4} Color Lab Center Ltd\./, 'the footer\'s legal name');
  assert.match(home, /Color Lab on LinkedIn/, 'the social link\'s name');
  assert.doesNotMatch(home, /Colour Lab|Centre Ltd/);
  const logo = copy.read('en-gb/index.html').match(/<a class="logo"[\s\S]*?<\/a>/)[0];
  assert.match(logo, /<span class="logo__word"[^>]*translate="no"[^>]*>Color Lab<\/span>/);
});

test('the British copy leaves client names and their logo alt text as written', { skip: needBritish }, () => {
  const html = copy.read('en-gb/index.html');
  const home = words(html);
  assert.match(home, /Center Point/, 'a client name in the logos and a quote');
  assert.match(home, /Color Center Works/);
  assert.doesNotMatch(home, /Centre Point|Colour Centre Works/);
  assert.match(html, /alt="Center Point"/, 'the logo picture\'s alt text');
});

test('the British copy leaves people\'s names as written: quote bylines, the call dialog\'s host, the article and its author box', { skip: needBritish }, () => {
  const home = words(copy.read('en-gb/index.html'));
  for (const name of ['Robin Color', 'Sam Center', 'Casey Center']) assert.ok(home.includes(name), `${name} stays as written`);
  assert.doesNotMatch(home, /Robin Colour|Sam Centre|Casey Centre/);
  const post = words(copy.read('en-gb/guides/color-plan/index.html'));
  assert.match(post, /A colour plan/, 'the title is respelled');
  assert.match(post, /Casey Center/, 'the byline and the author box keep the name');
  assert.doesNotMatch(post, /Casey Centre/);
  assert.match(post, /All articles by Casey/, 'the words around a first name read as before');
});
