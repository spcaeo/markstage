// The page's policy for each human check's widget: the vendor's own origins, and nothing more.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { humanCheckSources, withCspSources } from '../src/csp.mjs';

const POLICY = "default-src 'self'; script-src 'self'; frame-src 'self'; style-src 'self'; connect-src 'self'";

test('Turnstile: script and frame from Cloudflare only', () => {
  assert.equal(
    withCspSources(POLICY, humanCheckSources('turnstile')),
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src 'self' https://challenges.cloudflare.com; style-src 'self'; connect-src 'self'",
  );
});

test('reCAPTCHA v3: Google only under /recaptcha/, never all of www.google.com', () => {
  const policy = withCspSources(POLICY, humanCheckSources('recaptcha-v3'));
  assert.match(policy, /script-src 'self' https:\/\/www\.google\.com\/recaptcha\/ https:\/\/www\.gstatic\.com\/recaptcha\//);
  assert.match(policy, /frame-src 'self' https:\/\/www\.google\.com\/recaptcha\/ https:\/\/recaptcha\.google\.com\/recaptcha\//);
  assert.ok(!/https:\/\/www\.google\.com(?!\/recaptcha)/.test(policy), 'no bare www.google.com');
});

test('hCaptcha: its script, frame, style and connect origins', () => {
  const policy = withCspSources(POLICY, humanCheckSources('hcaptcha'));
  for (const d of ['script-src', 'frame-src', 'style-src', 'connect-src']) assert.match(policy, new RegExp(`${d} 'self' https://hcaptcha\\.com https://\\*\\.hcaptcha\\.com`), d);
});

test('several forms, one page: the vendors add up; an unknown kind or none adds nothing; every source is https', () => {
  const both = humanCheckSources(['turnstile', 'hcaptcha', 'turnstile']);
  assert.deepEqual(both.scriptOrigins, ['https://challenges.cloudflare.com', 'https://hcaptcha.com', 'https://*.hcaptcha.com']);
  assert.equal(withCspSources(POLICY, humanCheckSources('nope')), POLICY);
  assert.equal(withCspSources(POLICY, humanCheckSources([])), POLICY);
  for (const k of ['turnstile', 'recaptcha-v3', 'hcaptcha']) {
    for (const o of Object.values(humanCheckSources(k)).flat()) assert.ok(o.startsWith('https://') && o !== 'https://*', `${k}: ${o}`);
  }
});
