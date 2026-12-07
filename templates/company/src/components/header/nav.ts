// Which menu item is the current page. Works on the root address of a page: a regional copy's prefix is taken off first.
import { basePath } from '../../lib/paths';

export interface MenuItem {
  label: string;
  /** the address; for an item that links to an entry (`entry` in the file) the site has already filled it in */
  href?: string;
  /** the section this item stands for when a page's address does not say (a post belongs to the blog) */
  section?: string;
  desc?: string;
  children?: MenuItem[];
}

/** The page is this item's page, or lives below it. The home page is current only on itself. */
export function isCurrent(item: MenuItem, path: string, section?: string): boolean {
  const here = basePath(path);
  const own = item.href ? basePath(item.href) : undefined;
  if (section && (item.section === section || own === section)) return true;
  if (!own) return false;
  return own === '/' ? here === '/' : here === own || here.startsWith(own);
}
