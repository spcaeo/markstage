// Which copies of the site this build has, read from LOCALES in src/site/site.mjs, so a test never assumes the demo's
// British copy is there. Removing a copy is a first-hour change; the tests that need a second copy then say in plain
// words that they were skipped because the site has one copy (a skipped test is listed by the runner with its reason).
// Not a test itself (no .test.mjs name).
import { LOCALES } from '../src/site/site.mjs';

/** The copies other than the root one that have every page (a regional copy), e.g. the demo's British copy. */
export const REGIONAL = LOCALES.filter((l) => !l.default && l.everyPage);
/** Their prefixes without the leading slash, as folders of dist/: 'en-gb'. */
export const REGIONAL_DIRS = REGIONAL.map((l) => l.prefix.replace(/^\//, ''));
/** The demo's British copy, when the site still has it. */
export const BRITISH = LOCALES.find((l) => l.code === 'en-GB' && l.prefix === '/en-gb' && l.everyPage);

/** Pass as `{ skip }` to a test that compares the site with a second copy: false when there is one. */
export const needSecondCopy = REGIONAL.length > 0 ? false : 'skipped: the site has one copy, so there is no second copy to check';
/** Pass as `{ skip }` to a test about the demo's British copy (British spelling, the /en-gb/ prefix). */
export const needBritish = BRITISH ? false : needSecondCopy || 'skipped: the site has no British (en-GB) copy to check';
