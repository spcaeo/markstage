// @markstage/astro/img: which pictures of a page load early (docs/CONFIG.md "Pictures that load first"). The first
// `images.eager` pictures of a page (markstage.config) are loading="eager", the first of them also fetchpriority="high";
// every other picture is lazy. A picture can say `priority` itself: true loads it first whatever its place, false keeps
// it lazy and out of the count. Img.astro draws a picture by these rules; a site with its own picture component calls
// pictureAttrs() and spreads what it gets onto its <img>.
//
// The count is the order the page is drawn in, which is the order on the page: each picture takes its place before
// anything is awaited, so a section that waits for slow data does not let a later picture take its place. The same
// count runs in `astro dev` (the editor's canvas) and in the build, so the canvas shows the page as it is built.
import { CONFIG_KEY } from './authors.mjs';
import { loadConfig } from './config.mjs';

const counts = new WeakMap();

/** The next place on this page (0 for the first picture). `page` is the page's request (Astro.request); each page counts on its own. */
export function pictureIndex(page) {
  if (page === null || typeof page !== 'object') return Infinity;
  const n = counts.get(page) ?? 0;
  counts.set(page, n + 1);
  return n;
}

/**
 * The loading attributes of one picture: its `index` on the page, how many are `eager`, and its own `priority`.
 * @param {{index: number, eager?: number, priority?: boolean}} i
 * @returns {{loading: 'eager' | 'lazy', fetchpriority?: 'high', decoding: 'async'}}
 */
export function loadingFor({ index, eager = 0, priority }) {
  if (priority === true) return { loading: 'eager', fetchpriority: 'high', decoding: 'async' };
  if (priority === false || !(index < eager)) return { loading: 'lazy', decoding: 'async' };
  return index === 0 ? { loading: 'eager', fetchpriority: 'high', decoding: 'async' } : { loading: 'eager', decoding: 'async' };
}

let loaded = null;
async function eagerOf() {
  const given = globalThis[CONFIG_KEY];
  if (given) return given.images?.eager ?? 0;
  // outside the integration (a script, a test runner): the project the process runs in
  loaded ??= loadConfig(process.cwd()).then((r) => r?.config ?? null);
  return (await loaded)?.images?.eager ?? 0;
}

/**
 * The loading attributes of the next picture on a page. Call it as the first thing a picture does, before any await,
 * so the pictures keep their order on the page.
 * @param {object} page the page's request: Astro.request
 * @param {{priority?: boolean}} [own] `priority` of this picture
 */
export async function pictureAttrs(page, own = {}) {
  const index = own.priority === false ? Infinity : pictureIndex(page);
  return loadingFor({ index, eager: await eagerOf(), priority: own.priority });
}
