// The head kit's `social` settings (core/src/head.mjs): the site-wide defaults for share cards, checked in plain words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HEAD_DEFAULTS, readHead } from '../src/head.mjs';

test('with no social settings every part has its default', () => {
  const { head, issues } = readHead(null);
  assert.deepEqual(issues, []);
  assert.deepEqual(head.social, { siteName: '', locale: '', twitterCard: 'summary_large_image', twitterSite: '', image: '', imageAlt: '', icons: { favicon: '', appleTouchIcon: '' }, iconUrls: 'absolute' });
  assert.deepEqual(HEAD_DEFAULTS.social.icons, { favicon: '', appleTouchIcon: '' });
});

test('a good social part is kept, the handle gets its @ and the locale is kept as typed', () => {
  const { head, issues } = readHead({
    social: { siteName: ' Example Co ', locale: 'en-US', twitterCard: 'summary', twitterSite: 'exampleco', image: '/share.png', imageAlt: ' The logo on lime ', icons: { favicon: '/favicon.svg', appleTouchIcon: 'https://cdn.example.com/a.png' } },
  });
  assert.deepEqual(issues, []);
  assert.deepEqual(head.social, { siteName: 'Example Co', locale: 'en-US', twitterCard: 'summary', twitterSite: '@exampleco', image: '/share.png', imageAlt: 'The logo on lime', icons: { favicon: '/favicon.svg', appleTouchIcon: 'https://cdn.example.com/a.png' }, iconUrls: 'absolute' });
});

test('each wrong social value is named in plain words and the default stays', () => {
  const { head, issues } = readHead({ social: { siteName: 5, locale: 'English', twitterCard: 'big', twitterSite: '@a b', image: 'share.png', imageAlt: 5, icons: { favicon: 'javascript:alert(1)', appleTouchIcon: 3 }, extra: 1 } });
  const by = Object.fromEntries(issues.map((i) => [i.path, i.message]));
  assert.deepEqual(Object.keys(by).sort(), ['social.extra', 'social.icons.appleTouchIcon', 'social.icons.favicon', 'social.image', 'social.imageAlt', 'social.locale', 'social.siteName', 'social.twitterCard', 'social.twitterSite']);
  assert.match(by['social.twitterCard'], /summary_large_image/);
  assert.match(by['social.image'], /starts with \/ or a full address/);
  assert.equal(head.social.twitterCard, 'summary_large_image');
  assert.equal(head.social.image, '');
});

test('social must be an object, and icons too', () => {
  assert.equal(readHead({ social: [] }).issues[0].path, 'social');
  assert.equal(readHead({ social: { icons: 'x' } }).issues[0].path, 'social.icons');
});

test('iconUrls is absolute (the default) or relative, and anything else is refused in plain words', () => {
  assert.equal(readHead({ social: { iconUrls: 'relative' } }).head.social.iconUrls, 'relative');
  assert.equal(readHead({ social: { iconUrls: 'absolute' } }).head.social.iconUrls, 'absolute');
  const bad = readHead({ social: { iconUrls: 'short' } });
  assert.equal(bad.issues[0].path, 'social.iconUrls');
  assert.match(bad.issues[0].message, /absolute or relative/);
  assert.equal(bad.head.social.iconUrls, 'absolute');
});
