// Reading time: the words of the article's HTML at an average adult reading speed, never under one minute.
import { stripHtml } from './text';

const WORDS_PER_MINUTE = 230;

export const wordCount = (html: string) => stripHtml(html).split(' ').filter(Boolean).length;
export const readingMinutes = (html: string) => Math.max(1, Math.round(wordCount(html) / WORDS_PER_MINUTE));
