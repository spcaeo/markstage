// Attributes the editor keeps on a node without drawing them (a heading's id, a table's alignment, a list's tightness,
// a link's own form), so a block read and written back is the same Markdown. Its own module: the main editor's schema
// and the small rich-text box of the panel (rich-field.ts) both use it, and the panel must not import the schema (that
// made an import loop, and a production build ran a view class before the class it extends).
import { Extension } from '@tiptap/core';

export const KeptAttrs = Extension.create({
  name: 'keptAttrs',
  addGlobalAttributes: () => [
    { types: ['heading'], attributes: { id: { default: null, rendered: false } } },
    { types: ['table'], attributes: { align: { default: null, rendered: false } } },
    { types: ['bulletList', 'orderedList'], attributes: { tight: { default: true, rendered: false } } },
    { types: ['link'], attributes: { outer: { default: null, rendered: false }, order: { default: null, rendered: false } } },
  ],
});
