// The article boxes in the "+" / "/" block menu: a small drawing of each and the placeholder content a new one starts
// with (in the editor's document shape, see transform.ts).
import { PREVIEW_COLORS, bold, li, ol, p, svgBar, svgPreview, text, ul, type InserterEntry } from '@markstage/editor/pack';
import { faqItem } from './panels';

const { accent: A, tint: T, grey: G, line: L } = PREVIEW_COLORS;

export const INSERTER: InserterEntry[] = [
  {
    id: 'takeaways',
    title: 'Key takeaways',
    hint: 'Summary card under the cover',
    group: 'Article boxes',
    keywords: 'takeaways summary key points tldr',
    preview: svgPreview(`<rect x="7" y="7" width="58" height="34" rx="3" fill="#efeffe" stroke="${T}"/>` + svgBar(12, 12, 22, A, 2.5) + [20, 27, 34].map((y) => `<circle cx="14" cy="${y + 1.5}" r="2" fill="${A}"/>` + svgBar(19, y, 36)).join('')),
    make: () => ({ type: 'takeaways', content: [ul(li(text('First takeaway')), li(text('Second takeaway')), li(text('Third takeaway')))] }),
  },
  {
    id: 'callout',
    title: 'Call to action',
    hint: 'Card with a booking button',
    group: 'Article boxes',
    keywords: 'callout cta call to action button booking',
    preview: svgPreview(`<rect x="6" y="9" width="60" height="30" rx="7" fill="#efeffe" stroke="${T}"/><rect x="11" y="16" width="10" height="10" rx="3" fill="${A}"/>` + svgBar(25, 16, 18, '#0b1015') + svgBar(25, 23, 16) + `<rect x="47" y="19" width="15" height="8" rx="4" fill="${A}"/>`),
    make: () => ({
      type: 'callout',
      attrs: { heading: 'Want a second pair of eyes?', button: 'Book a free call', href: '/contact/' },
      content: [text('One sentence on what the reader gets from the call.')],
    }),
  },
  {
    id: 'steps',
    title: 'Steps',
    hint: 'Numbered timeline',
    group: 'Article boxes',
    keywords: 'steps timeline how to numbered process',
    preview: svgPreview(`<path d="M14 12v24" stroke="${A}" stroke-width="1.5"/>` + [11, 21, 31].map((y) => `<circle cx="14" cy="${y + 2}" r="3.5" fill="#fff" stroke="${A}" stroke-width="1.5"/>` + svgBar(22, y + 0.5, 34)).join('')),
    make: () => ({ type: 'steps', content: [ol(li(bold('First step'), text(' and what to do.')), li(bold('Second step'), text(' and what to do.')), li(bold('Third step'), text(' and what to do.')))] }),
  },
  {
    id: 'stats',
    title: 'Key numbers',
    hint: 'Big figures in a row',
    group: 'Article boxes',
    keywords: 'stats figures numbers metrics key numbers',
    preview: svgPreview(svgBar(9, 15, 14, A, 9) + svgBar(9, 28, 16) + svgBar(29, 15, 14, A, 9) + svgBar(29, 28, 16) + svgBar(49, 15, 14, A, 9) + svgBar(49, 28, 16)),
    make: () => ({ type: 'stats', attrs: { stats: [{ num: '92%', label: 'what this figure means' }, { num: '4', label: 'what this figure means' }] } }),
  },
  {
    id: 'sources',
    title: 'Sources',
    hint: 'A numbered list of where facts come from',
    group: 'Article boxes',
    keywords: 'sources references citations links',
    preview: svgPreview(`<rect x="6" y="7" width="60" height="34" rx="3" fill="#f7f7f8" stroke="${L}"/>` + [13, 22, 31].map((y) => svgBar(11, y, 5, G) + svgBar(20, y, 40)).join('')),
    make: () => ({ type: 'sources', content: [ol(li(text('Title of the source, who published it, when you read it. What it supports.')))] }),
  },
  {
    id: 'tableStack',
    title: 'Stacked table',
    hint: 'A table that becomes cards on a phone',
    group: 'Article boxes',
    keywords: 'table stack cards phone responsive',
    preview: svgPreview(`<rect x="6" y="6" width="28" height="36" rx="2" fill="#fff" stroke="${G}"/><path d="M6 15h28M6 24h28M6 33h28M20 6v36" stroke="${L}"/><rect x="40" y="7" width="26" height="10" rx="2" fill="#fff" stroke="${G}"/><rect x="40" y="19" width="26" height="10" rx="2" fill="#fff" stroke="${G}"/><rect x="40" y="31" width="26" height="10" rx="2" fill="#fff" stroke="${G}"/>`),
    make: () => ({ type: 'tableStack', content: [p(text('Write or paste the table here.'))] }),
  },
  {
    id: 'video',
    title: 'Video',
    hint: 'A poster that loads the player on a click',
    group: 'Article boxes',
    keywords: 'video youtube player chapters embed',
    preview: svgPreview(`<rect x="6" y="6" width="60" height="36" rx="3" fill="#141a2e"/><circle cx="36" cy="24" r="9" fill="${A}"/><path d="M33 19.5v9l8-4.5z" fill="#fff"/>`),
    make: () => ({
      type: 'video',
      attrs: { id: 'VIDEO_ID', title: 'Title of the video', length: '', date: '', poster: '' },
      content: [p(text('One sentence about the video.')), ul(li(text('0:00 Introduction')), li(text('1:00 The next part')))],
    }),
  },
  {
    id: 'faq',
    title: 'FAQ question',
    hint: 'Question and answer; next to others they group',
    group: 'Article boxes',
    keywords: 'faq question answer frequently asked',
    preview: svgPreview(`<rect x="6" y="7" width="60" height="34" rx="4" fill="#fff" stroke="${L}"/><path d="M6 15h60" stroke="${L}"/>` + svgBar(10, 10, 16) + `<text x="10" y="25" font-size="5" font-family="monospace" fill="${A}">01</text>` + svgBar(18, 22, 34, '#0b1015') + `<circle cx="59" cy="23.5" r="3" fill="none" stroke="${G}"/><path d="M6 30h60" stroke="${L}"/><text x="10" y="37" font-size="5" font-family="monospace" fill="${G}">02</text>` + svgBar(18, 34, 28, '#0b1015')),
    make: () => faqItem(),
  },
];
