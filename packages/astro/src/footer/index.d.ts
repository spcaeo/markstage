// Types for @markstage/astro/footer (the ready-made footer parts' data, docs/HEAD-KIT.md "Footer parts").
export interface BuiltWithWords {
  /** false when the owner turned the credit off (Site settings → Footer) */
  enabled: boolean;
  /** the link's words, in the page's locale */
  text: string;
}
export interface ReadAsWords {
  /** false when the owner turned "Read as" off (Site settings → Footer) */
  enabled: boolean;
  /** the group's name, "Read as" */
  label: string;
  /** the page itself, "Human" */
  human: string;
  /** the link to the Markdown copy, "Agent (Markdown)" */
  agent: string;
  /** why a page has no copy, said where the Markdown choice is plain text */
  noCopy: string;
}
export interface FooterWords {
  builtWith: BuiltWithWords;
  readAs: ReadAsWords;
}
export interface MarkdownPathOptions {
  /** the page's robots ("noindex, follow" or a list) */
  robots?: string | string[];
  /** the page's fields (or its entry): the robots are read from them as <Head> reads them */
  data?: Record<string, unknown>;
  entry?: { id: string; data: Record<string, unknown> };
  /** the page's HTTP status: 404 has no copy */
  status?: number;
  /** the page's address (markdownPathOf: the page being drawn by default) */
  path?: string;
}
/** The project page the credit links to. */
export declare const PROJECT_URL: string;
/** The page's locale code ('' on a site without locales). */
export declare function localeCodeOf(cfg: unknown, pagePath: string): string;
/** The footer parts as the page at `pagePath` shows them, for a normalized site config. */
export declare function footerFor(cfg: unknown, pagePath?: string): FooterWords;
/** The footer parts as the page being drawn shows them (`Astro`). */
export declare function footerOf(astro: { url: URL }): Promise<FooterWords>;
/** The address of the page's Markdown copy ("/posts/hello.md", encoded for a link), or null when the head kit writes none. */
export declare function markdownPathFor(cfg: unknown, pagePath?: string, opts?: MarkdownPathOptions): string | null;
/** The same for the page being drawn (`Astro`). */
export declare function markdownPathOf(astro: { url: URL; response?: { status?: number } }, opts?: MarkdownPathOptions): Promise<string | null>;
