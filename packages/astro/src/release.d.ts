export interface SiteRelease {
  version: string;
  commit: string | null;
  /** the commit count (or MARKSTAGE_BUILD) */
  build: number | null;
  builtAt: string | null;
  timeZone: string;
  /** "v1.2.0 · build 1424 · Dec 7, 2026 8:49 AM EST" */
  line: string;
  /** the checkout is a shallow clone, so `build` is cut short */
  shallow: boolean;
}
/** The release line of the site at `root` (the project the process runs in by default). */
export function siteRelease(opts?: { root?: string; env?: Record<string, string | undefined>; warn?: (message: string) => void }): SiteRelease;
/** The site's release, read when the module loads. */
export const release: SiteRelease;
export function releaseLine(parts: { version: string; build?: number | null; builtAt?: string | null; timeZone?: string }): string;
