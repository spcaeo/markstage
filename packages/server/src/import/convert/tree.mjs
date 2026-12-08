// Small readers of the importer's parsed tree ({tag, attrs, children} and {text}), shared by the converter rules
// (rules.mjs) and their conditions (when.mjs). Pure.

/** What a rule never reads inside: code that runs, drawings, frames and form controls. */
export const SKIPPED = new Set(['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'object', 'canvas', 'form', 'button', 'input', 'select', 'textarea']);

export const classesOf = (n) => String(n.attrs?.class ?? '').split(/\s+/).filter(Boolean);
export const kids = (n) => (n.children ?? []).filter((c) => c.tag);

/** The text of a node, runs of spaces folded to one (a block ends with a space, so words of two blocks do not join). */
export const plain = (n) => (n.text !== undefined ? n.text : SKIPPED.has(n.tag) ? '' : (n.children ?? []).map(plain).join(n.tag && /^(p|div|li|h\d|section|br|td|th|tr)$/.test(n.tag) ? ' ' : '')).replace(/\s+/g, ' ');
export const textIn = (n) => (n ? plain(n).trim() : '');
