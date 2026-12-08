// The side panel of an MDX component (and of its code): the component's literal settings (text, number, on/off) can
// be changed there, and so can a list or group of plain data (rows, `items={[{ q: 'Why?' }]}`); a setting that is code ({x}, {...props}) is shown read-only, with its copy button. Which is which
// is the model's (model.ts propFields); the save rewrites only the changed value, in its own quote style (core
// mdx.mjs applyProps).
import type { BlockUI } from '../pack';
import type { PanelCtx } from '../panel-form';
import { h } from '../panel-form';
import { copyable } from '../copy';
import { richOf } from '@markstage/core';
import { config } from '../runtime';
import { blankRow, codeWords, componentName, propFields, withProp, withRows, type Prop, type PropField, type RichSpec, type Row } from './model';

const propsOf = (ctx: PanelCtx): Prop[] => (ctx.node()?.attrs.props ?? []) as Prop[];

/** The settings of this component that hold rich text (the site config's `components`, docs/MDX.md). */
const richSpec = (ctx: PanelCtx): RichSpec => richOf(config()?.components, (ctx.node()?.attrs.name as string | null | undefined) ?? null);
/** The settings now: the card's, drawn again from the document at every call. */
const fieldsNow = (ctx: PanelCtx) => propFields(propsOf(ctx), false, richSpec(ctx));

/** Writes setting `i` as typed (nothing when it is not a value it can take). `multiline`: rich text keeps its paragraphs. */
function setProp(ctx: PanelCtx, i: number, typed: string | boolean, multiline = false): void {
  const props = withProp(propsOf(ctx), i, typed, multiline);
  if (props) ctx.set({ props });
}

/** Writes the rows of the list or group setting `i` (nothing when a number box holds a word). */
function setRows(ctx: PanelCtx, i: number, rows: Row[]): void {
  const props = withRows(propsOf(ctx), i, rows);
  if (props) ctx.set({ props });
}

/** A list of data: a row for each item with a box for each field (a list of words: one box), and Add. */
function listPanel(ctx: PanelCtx, f: Extract<PropField, { control: 'list' }>): void {
  const title = h('p', 'ms-mdx-prop__name');
  title.textContent = f.label;
  title.dataset.prop = f.label;
  ctx.add({ el: title });
  const now = () => {
    const g = fieldsNow(ctx)[f.index];
    return g?.control === 'list' ? g.rows : [];
  };
  ctx.rowList({
    rows: now,
    write: (rows) => setRows(ctx, f.index, rows),
    fields: f.shape.columns.map((c) => ({
      key: c.key,
      label: c.label,
      ...(f.rich.includes(c.key) ? { rich: true } : c.cell === 'boolean' ? { options: ['true', 'false'] as const } : c.cell === 'number' ? { placeholder: 'A number' } : {}),
    })),
    blank: blankRow(f.shape),
    noun: f.noun,
  });
}

/** A group of data: a box for each field. */
function groupPanel(ctx: PanelCtx, f: Extract<PropField, { control: 'group' }>): void {
  const title = h('p', 'ms-mdx-prop__name');
  title.textContent = f.label;
  title.dataset.prop = f.label;
  ctx.add({ el: title });
  const now = (key: string) => {
    const g = fieldsNow(ctx)[f.index];
    return g?.control === 'group' ? (g.rows[0]?.[key] ?? '') : '';
  };
  for (const c of f.shape.columns) {
    const write = (v: string) => setRows(ctx, f.index, [{ ...(fieldsNow(ctx)[f.index] as Extract<PropField, { control: 'group' }>).rows[0], [c.key]: v }]);
    const field = f.rich.includes(c.key)
      ? ctx.richText(c.label, () => now(c.key), write)
      : c.cell === 'boolean'
        ? ctx.segmented(c.label, [['true', 'On'], ['false', 'Off']], () => now(c.key), write)
        : ctx.input(c.label, () => now(c.key), write, c.cell === 'number' ? { hint: 'A number.' } : {});
    field.el.dataset.prop = `${f.label}.${c.key}`;
    ctx.add(field);
  }
}

/** A setting shown as written: code, or a component whose settings are kept as written. */
function readOnly(label: string, text: string, hint: string): { el: HTMLElement } {
  const wrap = h('div', 'ms-mdx-prop');
  wrap.dataset.prop = label;
  const name = h('span', 'ms-mdx-prop__label');
  name.textContent = label;
  const note = h('span', 'ms-mdx-prop__hint');
  note.textContent = hint;
  wrap.append(name, copyable(text, { label: label.toLowerCase(), className: 'ms-mdx-prop__code' }), note);
  return { el: wrap };
}

function componentPanel(ctx: PanelCtx): void {
  const node = ctx.node();
  if (!node) return;
  const title = h('p', 'ms-mdx-prop__name');
  title.textContent = `The ${componentName(node.attrs)} component`;
  ctx.add({ el: title });
  const fields = propFields(propsOf(ctx), !!node.attrs.fixed, richSpec(ctx));
  if (!fields.length) ctx.note('This component has no settings.');
  for (const f of fields) {
    const now = () => fieldsNow(ctx)[f.index]?.value;
    if (f.control === 'code') ctx.add(readOnly(f.label, f.value, f.hint));
    else if (f.control === 'list') listPanel(ctx, f);
    else if (f.control === 'group') groupPanel(ctx, f);
    else if (f.control === 'text' && f.rich) {
      const field = ctx.richText(f.label, () => String(now() ?? ''), (v) => setProp(ctx, f.index, v, true));
      field.el.dataset.prop = f.label;
      ctx.add(field);
    } else if (f.control === 'switch') ctx.add(ctx.segmented(f.label, [['true', 'On'], ['false', 'Off']], () => String(now() === true), (v) => setProp(ctx, f.index, v === 'true')));
    else {
      const field = ctx.input(f.label, () => String(now() ?? ''), (v) => setProp(ctx, f.index, v), f.control === 'number' ? { hint: 'A number.' } : {});
      if (f.control === 'number') field.el.querySelector('input')?.setAttribute('inputmode', 'decimal');
      field.el.dataset.prop = f.label;
      ctx.add(field);
    }
  }
  if (node.attrs.fixed && fields.length) ctx.note('This component sits in a list or a quotation, so its settings are kept as written.');
}

function codePanel(ctx: PanelCtx): void {
  const node = ctx.node();
  if (!node) return;
  ctx.note(codeWords(String(node.attrs.kind), String(node.attrs.source ?? '')));
  ctx.add(readOnly('Code', String(node.attrs.source ?? ''), 'Kept as written. A developer changes it, or you in Source mode.'));
}

/** The panel is drawn again when a list gains or loses a row (its own rows follow every other change). */
const listsKey = (props: unknown): string => ((props ?? []) as Prop[]).map((p) => (p.kind === 'json' && Array.isArray(p.value) ? p.value.length : '-')).join(',');

const DESCRIPTION = 'Part of the site’s code. Its words and simple settings are yours to change; the code stays as written.';

export const MDX_BLOCKS: BlockUI[] = [
  // the panel is drawn once per component (its fields follow the values as they change)
  { name: 'mdxComponent', label: 'Component', description: DESCRIPTION, panel: componentPanel, panelKey: (n) => String(n.attrs.source) + listsKey(n.attrs.props) },
  { name: 'mdxContainer', label: 'Component', description: DESCRIPTION, panel: componentPanel, panelKey: (n) => String(n.attrs.open) + listsKey(n.attrs.props) },
  { name: 'mdxCode', label: 'Code', panel: codePanel, panelKey: (n) => String(n.attrs.source) },
];
