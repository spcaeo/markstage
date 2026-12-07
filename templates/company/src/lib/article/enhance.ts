// The build-time enhancer for an article body. It reads the HTML the Markdown became and finishes the parts the writer
// wrote as plain blocks (tables, heading links, callouts, key numbers, quotes, the FAQ, the video block). Text is never
// changed, only marked up. It also returns the FAQ and the videos it found, for the page's structured data.
import { parseHtml, render } from './dom';
import { enhanceTables, type TableWords } from './tables';
import { callouts, headingLinks, outsideLinks, quoteNames, stats, type PartWords } from './parts';
import { enhanceFaq, readFaq, type FaqItem, type FaqWords } from './faq';
import { enhanceVideos, readVideos, type VideoData, type VideoWords } from './video';

export interface ArticleWords extends PartWords, TableWords {
  faq: FaqWords;
  video: VideoWords;
}
export interface EnhanceOptions {
  /** the article's full address, for heading links */
  pageUrl: string;
  /** names the call-to-action buttons */
  slug: string;
  words: ArticleWords;
  /** a picture path under src/assets/uploads/ -> its built address */
  poster: (src: string) => { src: string; width?: number; height?: number } | undefined;
}
export interface Parts {
  faq: FaqItem[];
  videos: VideoData[];
}
export interface Enhanced extends Parts {
  html: string;
}

/** The FAQ and the videos of an article, read from its HTML without changing it. */
export function readParts(html: string): Parts {
  const root = parseHtml(html);
  return { faq: readFaq(root), videos: readVideos(root) };
}

export function enhanceArticle(html: string, o: EnhanceOptions): Enhanced {
  const root = parseHtml(html);
  const videos = enhanceVideos(root, o.words.video, o.poster);
  enhanceTables(root, o.words);
  quoteNames(root);
  stats(root);
  callouts(root, o.slug, o.words);
  const faq = enhanceFaq(root, o.words.faq);
  headingLinks(root, o.pageUrl, o.words);
  outsideLinks(root);
  return { html: render(root), faq, videos };
}
