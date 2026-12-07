// What is wrong with a site's redirects (loops, chains, a page at the old address, a target that is not a page, a repeated
// address, a bad one) is worked out in core (@markstage/core/redirects, redirects-check.mjs), which the build and the shipped
// hook use too; the server reads it from there.
export { badFrom, badTo, checkRedirects, keyOf } from '@markstage/core/redirects';
