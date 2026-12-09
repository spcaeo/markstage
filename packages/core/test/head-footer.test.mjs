// The head kit's `footer` settings (core/src/head-footer.mjs): the ready-made footer parts' switches and words, per
// locale, checked in plain words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOOTER_DEFAULTS, PROJECT_URL, footerWords, readHead } from '../src/head.mjs';

test('with no footer settings every part is on, with its default words', () => {
  const { head, issues } = readHead(null);
  assert.deepEqual(issues, []);
  assert.equal(head.footer.builtWith.enabled, true);
  assert.equal(head.footer.builtWith.text, 'Built with Markstage');
  assert.deepEqual(head.footer.translations, {});
  assert.deepEqual(footerWords(head.footer).builtWith, { enabled: true, text: 'Built with Markstage' });
  assert.equal(FOOTER_DEFAULTS.builtWith.text, 'Built with Markstage');
  assert.deepEqual(head.footer.readAs, { enabled: true, label: 'Read as', human: 'Human', agent: 'Agent (Markdown)', noCopy: 'This page has no Markdown copy.' });
  assert.equal(PROJECT_URL, 'https://spcaeo.github.io/markstage/');
});

test('the switch and the words are kept; spaces are tidied; an empty word is the default', () => {
  const { head, issues } = readHead({ footer: { builtWith: { enabled: false, text: '  Made   with Markstage ' } } });
  assert.deepEqual(issues, []);
  assert.deepEqual(head.footer.builtWith, { enabled: false, text: 'Made with Markstage' });
  assert.equal(readHead({ footer: { builtWith: { text: '  ' } } }).head.footer.builtWith.text, 'Built with Markstage');
});

test('a translation gives a locale its own words; a word it leaves out is the main one', () => {
  const { head, issues } = readHead({ footer: { builtWith: { text: 'Made with Markstage' }, translations: { 'fr-CA': { builtWith: { text: 'Fait avec Markstage' } }, 'de-DE': {} } } }, { locales: ['en-CA', 'fr-CA', 'de-DE'] });
  assert.deepEqual(issues, []);
  assert.deepEqual(Object.keys(head.footer.translations), ['fr-CA'], 'a locale with nothing in it is left out');
  assert.equal(footerWords(head.footer, 'fr-CA').builtWith.text, 'Fait avec Markstage');
  assert.equal(footerWords(head.footer, 'en-CA').builtWith.text, 'Made with Markstage');
  assert.equal(footerWords(head.footer, 'de-DE').builtWith.text, 'Made with Markstage');
  assert.equal(footerWords(head.footer, 'fr-CA').builtWith.enabled, true, 'the switch is the main one: a translation has none');
});

test('each wrong footer value is named in plain words and the default stays', () => {
  const { head, issues } = readHead(
    {
      footer: {
        builtWith: { enabled: 'yes', text: 5, colour: 'red' },
        extra: {},
        translations: { 'fr-CA': { builtWith: { enabled: false, text: 'x'.repeat(81) } }, nope: {}, 'de-DE': { builtWith: { text: 'Erstellt durch Markstage' } } },
      },
    },
    { locales: ['en-CA', 'fr-CA'] },
  );
  const by = Object.fromEntries(issues.map((i) => [i.path, i.message]));
  assert.deepEqual(Object.keys(by).sort(), [
    'footer.builtWith.colour',
    'footer.builtWith.enabled',
    'footer.builtWith.text',
    'footer.extra',
    'footer.translations.de-DE',
    'footer.translations.fr-CA.builtWith.enabled',
    'footer.translations.fr-CA.builtWith.text',
    'footer.translations.nope',
  ]);
  assert.match(by['footer.builtWith.enabled'], /true or false/);
  assert.match(by['footer.translations.fr-CA.builtWith.text'], /longer than 80/);
  assert.match(by['footer.translations.de-DE'], /no locale “de-DE”/);
  assert.match(by['footer.extra'], /not a footer part/);
  assert.deepEqual(head.footer.builtWith, { enabled: true, text: 'Built with Markstage' });
  assert.deepEqual(head.footer.translations, {});
  assert.equal(readHead({ footer: [] }).issues[0].path, 'footer');
  assert.equal(readHead({ footer: { translations: 'fr' } }).issues[0].path, 'footer.translations');
});

test('footer is a setting of the file; a site without locales may name any language', () => {
  assert.deepEqual(readHead({ footer: {} }).issues, []);
  assert.deepEqual(readHead({ footer: { translations: { es: { builtWith: { text: 'Hecho con Markstage' } } } } }).issues, []);
  assert.match(readHead({ footers: {} }).issues[0].message, /footer\)/);
});

test('Read as: its switch and its four words, each checked; a translation gives some of them', () => {
  const { head, issues } = readHead(
    { footer: { readAs: { enabled: false, label: 'Read it as', human: 'People', agent: 'AI (Markdown)', noCopy: 'No plain-text copy here.' }, translations: { fr: { readAs: { label: 'Lire en' } } } } },
    { locales: ['en', 'fr'] },
  );
  assert.deepEqual(issues, []);
  assert.deepEqual(head.footer.readAs, { enabled: false, label: 'Read it as', human: 'People', agent: 'AI (Markdown)', noCopy: 'No plain-text copy here.' });
  assert.deepEqual(footerWords(head.footer, 'fr').readAs, { enabled: false, label: 'Lire en', human: 'People', agent: 'AI (Markdown)', noCopy: 'No plain-text copy here.' });
  const bad = readHead({ footer: { readAs: { label: 'x'.repeat(41), noCopy: 'y'.repeat(121), human: [], link: 'z' } } });
  assert.deepEqual(bad.issues.map((i) => i.path).sort(), ['footer.readAs.human', 'footer.readAs.label', 'footer.readAs.link', 'footer.readAs.noCopy']);
  assert.equal(bad.head.footer.readAs.label, 'Read as');
});
