// A very small DOM over ultrahtml (the HTML reader Astro itself uses), enough for the article build: find elements,
// read their text and attributes, and swap parts for new HTML. Text nodes keep their entities as written.
import { parse, renderSync, ELEMENT_NODE, TEXT_NODE } from 'ultrahtml';
import { decodeEntities } from './text';

export interface El {
  type: number;
  name: string;
  attributes: Record<string, string>;
  children: Node[];
  parent: El;
}
export interface TextNode {
  type: number;
  value: string;
  parent: El;
}
export type Node = El | TextNode | { type: number; parent: El; [key: string]: unknown };

export const parseHtml = (html: string): El => parse(html) as El;
export const render = (node: Node): string => renderSync(node as never);
export const isEl = (n: Node | undefined): n is El => !!n && n.type === ELEMENT_NODE;
export const isText = (n: Node | undefined): n is TextNode => !!n && n.type === TEXT_NODE;

export const kids = (el: El): El[] => (el.children ?? []).filter(isEl);

/** Every element under `root`, in document order. */
export function all(root: El): El[] {
  const out: El[] = [];
  const visit = (n: El) => {
    for (const c of n.children ?? []) {
      if (!isEl(c)) continue;
      out.push(c);
      visit(c);
    }
  };
  visit(root);
  return out;
}

export const hasClass = (el: El, cls: string) => (el.attributes?.class ?? '').split(/\s+/).includes(cls);
export const addClass = (el: El, cls: string) => {
  if (!hasClass(el, cls)) el.attributes.class = `${el.attributes.class ?? ''} ${cls}`.trim();
};
export const closest = (el: El, test: (e: El) => boolean): El | undefined => {
  for (let p = el.parent; p; p = p.parent) if (isEl(p) && test(p)) return p;
  return undefined;
};

/** The words inside a node as a reader sees them (entities decoded, spaces collapsed). */
export function text(node: Node): string {
  const raw = (n: Node): string => (isText(n) ? n.value : isEl(n) ? n.children.map(raw).join(n.name === 'br' ? ' ' : '') : '');
  return decodeEntities(raw(node)).replace(/\s+/g, ' ').trim();
}

export const inner = (el: El) => el.children.map(render).join('');

function adopt(parent: El, nodes: Node[]) {
  for (const n of nodes) n.parent = parent;
  return nodes;
}

export function setInner(el: El, html: string) {
  el.children = adopt(el, parseHtml(html).children);
}
export function append(el: El, html: string) {
  el.children.push(...adopt(el, parseHtml(html).children));
}
export function prepend(el: El, html: string) {
  el.children.unshift(...adopt(el, parseHtml(html).children));
}
function splice(node: Node, offset: number, remove: number, html: string) {
  const p = node.parent;
  const i = p.children.indexOf(node);
  p.children.splice(i + offset, remove, ...adopt(p, parseHtml(html).children));
}
export const replaceWith = (node: Node, html: string) => splice(node, 0, 1, html);
export const insertBefore = (node: Node, html: string) => splice(node, 0, 0, html);
export const insertAfter = (node: Node, html: string) => splice(node, 1, 0, html);
export const remove = (node: Node) => node.parent.children.splice(node.parent.children.indexOf(node), 1);
