// Labels and settings of the article boxes (call-to-action heading, button and link, key-number rows, the video's
// settings, the FAQ question). Every change goes straight to the canvas.
import { text, p, type BlockUI, type JSONContent, type PanelCtx } from '@markstage/editor/pack';

export const faqItem = (q = 'Your question?', a = 'The answer, in two or three sentences.'): JSONContent => ({
  type: 'faq',
  content: [{ type: 'faqQuestion', content: q ? [text(q)] : [] }, p(text(a))],
});

const sizeOf = (ctx: PanelCtx) => ctx.node()?.nodeSize ?? 0;

export const BLOCKS: BlockUI[] = [
  { name: 'takeaways', label: 'Key takeaways', description: 'A summary card: a short list of the points a reader should keep.' },
  {
    name: 'callout',
    label: 'Call to action',
    inlineBody: true,
    panel(ctx) {
      const attr = (k: string) => () => ctx.node()?.attrs[k] ?? '';
      const set = (k: string) => (v: string) => ctx.set({ [k]: v });
      ctx.add(
        ctx.input('Heading', attr('heading'), set('heading')),
        ctx.input('Button text', attr('button'), set('button')),
        ctx.input('Fallback link', attr('href'), set('href'), { placeholder: '/contact/', link: true, hint: 'Where the button goes when scripts are off. On the site it opens the booking dialog.' }),
      );
      ctx.note('Heading, text and button text can also be edited on the canvas. The icon and the trust line under the button are added by the site.');
    },
  },
  { name: 'steps', label: 'Steps', description: 'A numbered timeline: write an ordered list inside it.' },
  {
    name: 'stats',
    label: 'Key numbers',
    panel(ctx) {
      ctx.rows(
        'stats',
        [
          { key: 'num', label: 'Figure', placeholder: '92%' },
          { key: 'label', label: 'What it means', placeholder: 'share of items tracked' },
        ],
        { num: '', label: '' },
        'figure',
      );
      ctx.note('The figures count up once when they scroll into view (the site\'s motion settings can turn that off).');
    },
  },
  { name: 'sources', label: 'Sources', description: 'The article\'s sources: an ordered list, each a link, who published it, when you read it and what it supports.' },
  { name: 'tableStack', label: 'Stacked table', description: 'A table that becomes one card per row on a phone. Put the table inside.' },
  {
    name: 'video',
    label: 'Video',
    description: 'A poster with a play button; the player loads only on a click. Write one sentence about the video, then its chapters as a list of "m:ss Title" lines.',
    panel(ctx) {
      const attr = (k: string) => () => ctx.node()?.attrs[k] ?? '';
      const set = (k: string) => (v: string) => ctx.set({ [k]: v });
      ctx.add(
        ctx.input('Video id', attr('id'), set('id'), { placeholder: 'the id from the video address' }),
        ctx.input('Title', attr('title'), set('title')),
        ctx.input('Length', attr('length'), set('length'), { placeholder: '4:12' }),
        ctx.input('Date', attr('date'), set('date'), { placeholder: '2026-12-02', hint: 'The day it was published (for search engines).' }),
        ctx.input('Poster picture', attr('poster'), set('poster'), { placeholder: 'posts/video-poster.svg', hint: 'A path under the uploads folder.' }),
      );
    },
  },
  {
    name: 'faqGroup',
    label: 'FAQ',
    description: 'The FAQ block: the site numbers the questions and adds the count bar. The same words are written as FAQ data for search engines.',
    panelKey: (n) => String(n.childCount),
    panel(ctx) {
      ctx.stat(`${ctx.node()?.childCount ?? 0} questions`);
      ctx.items('question', (q) => q.firstChild?.textContent || 'Question not written yet');
      ctx.actions(ctx.button('plus', 'Add a question at the end', () => ctx.insert(ctx.pos + sizeOf(ctx) - 1, faqItem('', 'The answer.'))));
    },
  },
  {
    name: 'faq',
    label: 'FAQ question',
    panel(ctx) {
      const q = () => ctx.node()?.firstChild?.textContent ?? '';
      const setQ = (v: string) => {
        const first = ctx.node()?.firstChild;
        if (!first || first.type.name !== 'faqQuestion') return;
        const { state, view } = ctx.editor;
        view.dispatch(state.tr.replaceWith(ctx.pos + 2, ctx.pos + 2 + first.content.size, v ? state.schema.text(v) : []));
      };
      ctx.add(ctx.input('Question', q, setQ, { area: true }));
      ctx.actions(
        ctx.button('plus', 'Add a question below', () => ctx.insert(ctx.pos + sizeOf(ctx), faqItem('', 'The answer.'))),
        ctx.button('trash', 'Delete question', () => ctx.remove(ctx.pos), 'danger'),
      );
      ctx.note('The answer is edited on the canvas. Questions next to each other form one FAQ block, numbered by the site.');
    },
  },
  { name: 'table', label: 'Table', description: 'Edit cells on the canvas. A column of numbers lines up on the right when the site is built.' },
];
