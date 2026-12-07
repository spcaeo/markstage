// The head kit's `organization` settings (core/src/head-org.mjs): who the site belongs to, checked in plain words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readHead } from '../src/head.mjs';

test('with no organization settings every part is empty', () => {
  const { head, issues } = readHead(null);
  assert.deepEqual(issues, []);
  assert.deepEqual(head.organization, { name: '', legalName: '', logo: '', description: '', email: '', phone: '', address: '', country: '', foundingYear: null, sameAs: [] });
});

test('a good organization is kept; the country is upper-cased and a year typed as text is a number', () => {
  const org = { name: 'Example Co', legalName: 'Example Co Ltd.', logo: '/logo.png', description: 'We plan.', email: 'hello@example.com', phone: '+1 555 010 0100', address: '1 Main Street, Toronto', country: 'ca', foundingYear: '2019', sameAs: ['https://www.linkedin.com/company/example', 'https://x.com/exampleco', 'https://x.com/exampleco'] };
  const { head, issues } = readHead({ organization: org });
  assert.deepEqual(issues, []);
  assert.deepEqual(head.organization, { ...org, country: 'CA', foundingYear: 2019, sameAs: ['https://www.linkedin.com/company/example', 'https://x.com/exampleco'] });
});

test('each wrong value is named in plain words and left out', () => {
  const { head, issues } = readHead({ organization: { name: 5, logo: 'logo.png', email: 'nobody', phone: 'call me', country: 'Canada', foundingYear: 99, sameAs: ['linkedin.com/x', 3], extra: 1 } });
  const paths = issues.map((i) => i.path).sort();
  assert.deepEqual(paths, ['organization.country', 'organization.email', 'organization.extra', 'organization.foundingYear', 'organization.logo', 'organization.name', 'organization.phone', 'organization.sameAs.0', 'organization.sameAs.1']);
  assert.match(issues.find((i) => i.path === 'organization.country').message, /two-letter code/);
  assert.equal(head.organization.email, '');
  assert.equal(head.organization.foundingYear, null);
});

test('organization must be an object and sameAs a list', () => {
  assert.equal(readHead({ organization: [] }).issues[0].path, 'organization');
  assert.equal(readHead({ organization: { sameAs: 'x' } }).issues[0].path, 'organization.sameAs');
});
