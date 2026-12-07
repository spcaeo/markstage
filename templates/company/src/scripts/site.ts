// The page's one script: each area starts its own part. An area owns its client.ts; this file only calls them.
// Each start function runs on its own: an error in one is reported in the console and does not stop the others, so a
// bug in the menu never takes the calls to action or the animations with it.
import { initChrome } from '../components/header/client';
import { initArticle } from '../components/article/client';
import { initCta } from '../components/cta/client';
import { initMotion } from '../components/motion/client';
import { initRegion } from '../components/region/client';

/** Runs one area's start function; a failure is logged and swallowed. */
function start(name: string, init: () => void): void {
  try {
    init();
  } catch (err) {
    console.error(`[site] ${name} did not start:`, err);
  }
}

export function initSite() {
  start('chrome', initChrome);
  start('motion', initMotion);
  start('article', initArticle);
  start('cta', initCta);
  start('region', initRegion);
}
