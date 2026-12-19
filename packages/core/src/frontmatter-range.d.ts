/** Where the fields start (`open`), where the closing `---` starts (`close`) and where the body starts (`end`). */
export interface FrontmatterRange { open: number; close: number; end: number }
export class FrontmatterError extends Error { code: 'front-matter' }
export function frontmatterAt(text: string): FrontmatterRange | null;
export function assertReadable(text: string): void;
export function bodyOf(text: string): string;
export function splitFrontmatter(text: string): { frontmatter: string; body: string };
export function hasFrontmatter(text: string): boolean;
