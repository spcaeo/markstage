// The spelling of a copy: a module in markstage/ (the same file the editor uses to list what changes). A copy names
// it in src/site/site.mjs as `spelling: './markstage/spelling-en-gb.ts'`.
const modules = import.meta.glob<{ default: (text: string) => string }>('/markstage/spelling-*.ts', { eager: true });

/** The function that respells text for a copy; text is returned as it is for a copy with no spelling. */
export function spellerFor(copy: { spelling?: string; code: string }): (text: string) => string {
  if (!copy.spelling) return (text) => text;
  const mod = modules[copy.spelling.replace(/^\./, '')];
  if (!mod) throw new Error(`The copy ${copy.code} names the spelling module ${copy.spelling}, which does not exist (src/site/site.mjs)`);
  return mod.default;
}
