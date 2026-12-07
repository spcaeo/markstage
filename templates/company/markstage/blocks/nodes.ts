// The article boxes as editor nodes, each drawn with the classes the site's CSS styles (views/*.ts). Two shapes exist
// only inside the editor (transform.ts maps them to and from the document): `faqGroup` + `faqQuestion` (a run of FAQs
// drawn as the site's one FAQ block, the question edited in place).
import { Node, atomNode } from '@markstage/editor/pack';
import { StatsView } from './views/atoms';
import { CalloutView, FaqGroupView, FaqView, TakeawaysView } from './views/boxes';

// an editor's lock on one box (markdown.mjs reads data-lock into it and writes it back): kept on every box the
// document has, or a load and save would drop it
const LOCK = { lock: { default: null, rendered: false } };

const box = (name: string, cls: string, extra: Partial<Parameters<typeof Node.create>[0]> = {}) =>
  Node.create({
    name,
    group: 'block',
    content: 'block+',
    defining: true,
    parseHTML: () => [{ tag: `div.${cls.split(' ')[0]}` }],
    renderHTML: () => ['div', { class: cls, 'data-ms-box': name }, 0],
    addAttributes: () => LOCK,
    ...extra,
  });

const Takeaways = Node.create({
  name: 'takeaways',
  group: 'block',
  content: 'block+',
  defining: true,
  parseHTML: () => [{ tag: 'aside.takeaways' }],
  renderHTML: () => ['aside', { class: 'takeaways' }, 0],
  addAttributes: () => LOCK,
  addNodeView: () => (p) => new TakeawaysView(p.node, p.view, p.getPos),
});

const Sources = Node.create({
  name: 'sources',
  group: 'block',
  content: 'block+',
  defining: true,
  parseHTML: () => [{ tag: 'aside.sources' }],
  renderHTML: () => ['aside', { class: 'sources', 'data-ms-box': 'sources' }, 0],
  addAttributes: () => LOCK,
});

const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'inline*',
  defining: true,
  addAttributes: () => ({ heading: { default: '' }, button: { default: '' }, href: { default: '' }, ...LOCK }),
  parseHTML: () => [{ tag: 'div.callout' }],
  renderHTML: () => ['div', { class: 'callout' }, ['p', 0]],
  addNodeView: () => (p) => new CalloutView(p.node, p.view, p.getPos),
});

const Steps = box('steps', 'steps');
const TableStack = box('tableStack', 'table-stack');
// the video: its settings (video id, title, length, date, poster) are in the side panel; the sentence and the chapter
// list are written on the canvas
const Video = box('video', 'video ms-video', {
  addAttributes: () => ({ id: { default: '' }, title: { default: '' }, length: { default: '' }, date: { default: '' }, poster: { default: '' }, ...LOCK }),
});

const Stats = atomNode('stats', { stats: { default: [] }, ...LOCK }, StatsView);

const FaqGroup = Node.create({
  name: 'faqGroup',
  group: 'block',
  content: 'faq+',
  parseHTML: () => [{ tag: 'div.faq' }],
  renderHTML: () => ['div', { class: 'faq' }, 0],
  addNodeView: () => (p) => new FaqGroupView(p.node, p.view, p.getPos),
});
const Faq = Node.create({
  name: 'faq',
  group: 'block',
  content: 'faqQuestion block+',
  defining: true,
  // a run of FAQs is one box: its lock is the first FAQ's (as the server reads it)
  addAttributes: () => LOCK,
  parseHTML: () => [{ tag: 'details' }],
  renderHTML: () => ['details', 0],
  // closed as on the site; it opens when the writer clicks into it or on its +
  addNodeView: () => (p) => new FaqView(p.node, p.view, p.getPos),
});
const FaqQuestion = Node.create({
  name: 'faqQuestion',
  content: 'text*',
  marks: '',
  defining: true,
  parseHTML: () => [{ tag: 'summary' }],
  renderHTML: () => ['summary', ['h3', 0]],
});

export const NODES = [Takeaways, Sources, Callout, Steps, TableStack, Video, Stats, FaqGroup, Faq, FaqQuestion];
