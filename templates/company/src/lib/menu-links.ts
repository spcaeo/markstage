// Menus follow Markstage's contract: an item with `"entry": "<collection>/<id>"` is a link to that entry, turned into
// the entry's address when the site is built, so moving a page never breaks the menu. An item with `href` links to
// an address. An item with neither is a heading that opens its list. Pure code: settings.ts supplies the lookup.

/** The address of an entry: undefined when there is no such entry; a message when it has no address or is not built. */
export type AddressOf = (collection: string, id: string) => Promise<string | { problem: string } | undefined>;

interface Item {
  label: string;
  href?: string;
  entry?: string;
  children?: Item[];
  [key: string]: unknown;
}

/** One item and its children, with `entry` turned into `href`. */
async function resolveItem<T extends Item>(item: T, addressOf: AddressOf, where: string): Promise<T> {
  let out = item;
  if (item.entry) {
    const [collection, ...rest] = item.entry.split('/');
    const id = rest.join('/');
    if (!collection || !id) throw new Error(`The menu item "${item.label}" (${where}) has entry "${item.entry}": write it as <collection>/<id>, such as "pages/about"`);
    const found = await addressOf(collection, id);
    if (found === undefined) throw new Error(`The menu item "${item.label}" (${where}) links to "${item.entry}", which does not exist: pick another page in "Site menus", or give the item an href`);
    if (typeof found !== 'string') throw new Error(`The menu item "${item.label}" (${where}) links to "${item.entry}", which ${found.problem}`);
    out = { ...item, href: found };
  }
  if (item.children?.length) out = { ...out, children: await Promise.all(item.children.map((c, i) => resolveItem(c, addressOf, `${where}, child ${i + 1}`))) };
  return out;
}

const resolveList = <T extends Item>(items: T[], addressOf: AddressOf, where: string) => Promise.all(items.map((item, i) => resolveItem(item, addressOf, `${where}, item ${i + 1}`)));

/** The menu entry (primary, footer columns, legal) with every `entry` link turned into an address. */
export async function resolveMenus<M extends { primary: Item[]; footer: Record<string, Item[]>; legal: Item[] }>(menus: M, addressOf: AddressOf): Promise<M> {
  const footer = Object.fromEntries(await Promise.all(Object.entries(menus.footer).map(async ([heading, items]) => [heading, await resolveList(items, addressOf, `footer "${heading}"`)])));
  return { ...menus, primary: await resolveList(menus.primary, addressOf, 'primary'), footer, legal: await resolveList(menus.legal, addressOf, 'legal') };
}
