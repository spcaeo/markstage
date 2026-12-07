// The FAQ: a run of two or more top-level <details>, each with its question in an <h3> inside <summary>. The run
// becomes one block (a count and "Expand all"), and the same text is returned as data for the page's FAQPage markup,
// so what a search engine reads is exactly what the page shows.
import { hasClass, kids, remove, render, replaceWith, text, type El, inner } from './dom';
import { escapeAttr, escapeHtml } from './text';
import { iconSvg } from '../../components/ui/icons';

export interface FaqItem {
  question: string;
  answer: string;
  /** the same two as HTML, for a reader of the data who needs the marks in them (a part not to be respelled) */
  questionHtml?: string;
  answerHtml?: string;
}
/** The marker the page's FAQ strip is placed at (Enhance.astro splits the body here and draws the strip). */
export const FAQ_ASK_MARK = '<!--faq-ask-->';

export interface FaqWords {
  count: (n: number) => string;
  expand: string;
  collapse: string;
}

const isQuestion = (n: El | undefined): n is El => !!n && n.name === 'details' && !hasClass(n, 'howto');

/** The runs of consecutive question <details> directly under the body. */
function runs(root: El): El[][] {
  const out: El[][] = [];
  const list = kids(root);
  for (let i = 0; i < list.length; i++) {
    if (!isQuestion(list[i]) || isQuestion(list[i - 1])) continue;
    const run = [list[i]];
    for (let j = i + 1; isQuestion(list[j]); j++) run.push(list[j]);
    if (run.length >= 2) out.push(run);
  }
  return out;
}

function itemOf(details: El): FaqItem {
  const summary = kids(details).find((k) => k.name === 'summary');
  const answer = kids(details)
    .filter((k) => k !== summary)
    .map((k) => text(k))
    .filter(Boolean)
    .join(' ');
  const answerHtml = kids(details)
    .filter((k) => k !== summary)
    .map((k) => inner(k))
    .filter(Boolean)
    .join(' ');
  return { question: summary ? text(summary) : '', answer, questionHtml: summary ? inner(summary) : '', answerHtml };
}

/** The questions of the page's FAQ, read only (nothing changes). */
export const readFaq = (root: El): FaqItem[] => runs(root).flat().map(itemOf);

/** Wraps each FAQ run in its block and returns the questions. */
export function enhanceFaq(root: El, words: FaqWords): FaqItem[] {
  const items: FaqItem[] = [];
  for (const run of runs(root)) {
    items.push(...run.map(itemOf));
    const html = run.map((d) => render(d)).join('\n');
    for (const d of run.slice(1)) remove(d);
    replaceWith(
      run[0],
      `<div class="faq" data-faq><div class="faq__bar"><span class="mono-label">${escapeHtml(words.count(run.length))}</span>` +
        `<button type="button" class="faq__all" data-faq-all data-expand="${escapeAttr(words.expand)}" data-collapse="${escapeAttr(words.collapse)}">` +
        `${iconSvg('chevrons-up-down', 14)}<span>${escapeHtml(words.expand)}</span></button></div>${html}</div>${FAQ_ASK_MARK}`,
    );
  }
  return items;
}
