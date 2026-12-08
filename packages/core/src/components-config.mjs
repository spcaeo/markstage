// `components` of the site config (docs/MDX.md "Rich text in a setting"): what a site says about the components its MDX
// files use. For now one thing, which settings hold rich text: a setting written as Markdown, edited in the side panel
// with the editor's rich-text editor instead of a plain box.
//
//   components: {
//     Faq: { rich: ['items.a'] },        // the `a` of every item of the list `items={[{ q, a }]}`
//     Callout: { rich: ['body'] },       // a text setting: body="Some **bold** words"
//   }
//
// A path is a setting's name, or a setting's name and a field of its list items or group ("items.a", "cta.note"). A list
// of plain words (`points={['one', 'two']}`) is named by the setting alone. Pure: the server, the Astro integration and
// the editor's tests share it.

const COMPONENT = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/;
const PART = /^[A-Za-z_$][\w$-]*$/;
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The normalized `components`: {<component name>: {rich: [paths]}}. {} when the site names none.
 * @param {unknown} raw
 * @param {(message: string) => never} fail
 * @returns {Record<string, { rich: string[] }>}
 */
export function componentsConfigOf(raw, fail = (m) => { throw new Error(m); }) {
  if (raw === undefined || raw === null) return {};
  if (!plain(raw)) fail('components must be an object such as {Faq: {rich: ["items.a"]}}.');
  const out = {};
  for (const [name, c] of Object.entries(raw)) {
    if (!COMPONENT.test(name)) fail(`components: "${name}" is not a component name (as it is written in the MDX file: Faq, Ui.Faq).`);
    if (!plain(c)) fail(`components.${name} must be {rich: [...]}.`);
    for (const k of Object.keys(c)) if (k !== 'rich') fail(`components.${name}.${k}: only "rich" is known.`);
    const rich = c.rich ?? [];
    if (!Array.isArray(rich)) fail(`components.${name}.rich must be a list of setting names, such as ["body", "items.a"].`);
    const paths = [];
    for (const p of rich) {
      const parts = typeof p === 'string' ? p.split('.') : [];
      if (parts.length < 1 || parts.length > 2 || !parts.every((x) => PART.test(x))) fail(`components.${name}.rich: "${String(p)}" must be a setting name, or a setting and a field ("items.a").`);
      if (!paths.includes(p)) paths.push(p);
    }
    out[name] = { rich: paths };
  }
  return out;
}

/**
 * Which parts of a component's settings hold rich text: `{whole: [setting names], fields: {setting: [field names]}}`.
 * @param {Record<string, { rich: string[] }> | null | undefined} components
 * @param {string | null | undefined} name the component, as written
 */
export function richOf(components, name) {
  const out = { whole: new Set(), fields: new Map() };
  for (const p of (name && components?.[name]?.rich) || []) {
    const [prop, field] = p.split('.');
    if (field === undefined) out.whole.add(prop);
    else out.fields.set(prop, new Set([...(out.fields.get(prop) ?? []), field]));
  }
  return out;
}
