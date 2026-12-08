// Types for the parts of @markstage/core/html-tree the editor uses (a markdown field typed in place, docs/SECTIONS.md).
export interface HtmlNode {
  tag?: string;
  text?: string;
  attrs?: Record<string, string>;
  children?: HtmlNode[];
}
export function parseHtml(html: string): HtmlNode;
export function toMarkdown(node: HtmlNode, options?: { base?: string; src?: (url: string) => string; link?: (url: string) => string; mdx?: boolean }): string;
export function safeUrl(value: unknown, base?: string): string | null;
