// The article's browser code. initArticle starts each part that the page has; on a page with none of them it does
// nothing. Every part settles at once when the visitor asks for reduced motion.
import { initToc } from './toc';
import { initTableScroll } from './table-scroll';
import { initVideo } from './video';
import { initArticleParts } from './parts';
import { initReading } from './reading';
import { initLinkCards } from './link-cards';

export function initArticle() {
  initToc();
  if (document.querySelector('[data-table-box]')) initTableScroll();
  if (document.querySelector('[data-video-block]')) initVideo();
  initArticleParts();
  initReading();
  if (document.querySelector('[data-lc-card]')) initLinkCards();
}
