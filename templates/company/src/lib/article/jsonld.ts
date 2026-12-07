// Structured data an article adds to the page (Seo.astro adds the article, the author and the breadcrumbs).
import type { FaqItem } from './faq';
import { isoDuration, type VideoData } from './video';

/**
 * An FAQPage whose questions and answers are the words the page shows. `plain` turns a question's or an answer's HTML
 * into the text of the copy being built (respelled, tags out); with it the node is marked `_respelled`, so Seo.astro
 * does not respell it again.
 */
export function faqJsonLd(items: FaqItem[], plain?: (html: string) => string): object | undefined {
  if (!items.length) return undefined;
  const words = (html: string | undefined, text: string) => (plain && html ? plain(html).replace(/\s+/g, ' ').trim() : text);
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    ...(plain ? { _respelled: true } : {}),
    mainEntity: items.map((i) => ({ '@type': 'Question', name: words(i.questionHtml, i.question), acceptedAnswer: { '@type': 'Answer', text: words(i.answerHtml, i.answer) } })),
  };
}

/** A VideoObject for a video block, with its chapters as clips. `thumbnail` is the poster's full address. */
export function videoJsonLd(v: VideoData, pageUrl: string, thumbnail?: string): object {
  const end = (i: number) => v.chapters[i + 1]?.at ?? v.seconds;
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: v.title,
    description: v.description || v.title,
    ...(thumbnail ? { thumbnailUrl: [thumbnail] } : {}),
    ...(v.date ? { uploadDate: v.date } : {}),
    ...(v.seconds ? { duration: isoDuration(v.seconds) } : {}),
    embedUrl: `https://www.youtube-nocookie.com/embed/${v.id}`,
    ...(v.chapters.length && v.seconds
      ? { hasPart: v.chapters.map((c, i) => ({ '@type': 'Clip', name: c.label, startOffset: c.at, endOffset: end(i), url: `${pageUrl}#t=${c.at}` })) }
      : {}),
  };
}
