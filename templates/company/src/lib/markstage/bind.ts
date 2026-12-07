// Field bindings for the Markstage editor: the attributes that tell the editor which field of a page an element shows,
// so a writer edits it on the real page. They are added only when MARKSTAGE_EDITOR=1 is set for the build or the dev
// server; in every other build each helper returns nothing and the output is the same as without them.
//
// The helpers come from @markstage/astro. A section is stored in the page's `sections` list as
// { discriminant, value } (src/lib/schema/pages.ts), so section 3's heading is the field "sections.3.value.heading".
//
// How a section component uses it:
//   - `Sections.astro` makes a binder per section (sectionBinder) and hands it down as the `b` prop.
//   - A component spreads a binding only onto an element that has a class attribute (Astro gives any other element
//     with a spread its own scoping class): <h2 class="title" {...b('heading')} set:html={heading} />
//   - For an element without a class, write the attributes one by one: data-ms-field={b.field('x')} data-ms-kind={b.kind()}.
import { binder, bind, bindSection, fieldPath, editing, sectionBinder, KINDS } from '@markstage/astro/bind';
import type { Binder, Binding, BindKind } from '@markstage/astro/bind';

export { bind, binder, bindSection, fieldPath, editing, sectionBinder, KINDS };
export type { Binder, Binding, BindKind };
