// Tables in an article body get their box: a scroll area with edge shadows (table-scroll.ts), a first column that
// stays put on wide tables, right-aligned number columns, and, for a table wrapped in <div class="table-stack">, a
// stack of cards on a phone. The text is never changed, only wrapped and marked.
import { numericColumns } from './numeric.mjs';
import { all, closest, hasClass, addClass, kids, replaceWith, render, text, type El } from './dom';
import { escapeAttr } from './text';

const cellsOf = (row: El) => kids(row).filter((c) => c.name === 'td' || c.name === 'th');
const spanOf = (cell: El) => Number(cell.attributes.colspan) || 1;
const aligned = (cell: El) => 'align' in cell.attributes || /text-align/i.test(cell.attributes.style ?? '');

/** A column whose body cells are all numbers gets class "num" on every cell (prose-blocks.css aligns it right). */
function markNumeric(table: El, rows: El[]) {
  if (!rows.length || all(table).some((e) => e.attributes.rowspan && e.attributes.rowspan !== '1')) return;
  const inHead = (r: El) => r.parent?.name === 'thead';
  const firstIsHead = !rows.some(inHead) && cellsOf(rows[0]).every((c) => c.name === 'th');
  const body = rows.filter((r, i) => !inHead(r) && !(firstIsHead && i === 0));
  const explicit = new Set<number>();
  for (const r of rows) {
    let col = 0;
    for (const c of cellsOf(r)) {
      if (aligned(c)) for (let i = 0; i < spanOf(c); i++) explicit.add(col + i);
      col += spanOf(c);
    }
  }
  // the first column names the row, even when its names are numbers (a week, a year), so it stays left-aligned
  explicit.add(0);
  const nums = numericColumns(body.map((r) => cellsOf(r).map((c) => ({ text: text(c), span: spanOf(c) }))), explicit);
  if (!nums.size) return;
  for (const r of rows) {
    let col = 0;
    for (const c of cellsOf(r)) {
      if (spanOf(c) === 1 && nums.has(col)) addClass(c, 'num');
      col += spanOf(c);
    }
  }
}

/** Each body cell of a stacked table carries its column head's words, which the phone card shows above the value. */
function stackLabels(rows: El[]) {
  const head = rows.find((r) => cellsOf(r).length && cellsOf(r).every((c) => c.name === 'th'));
  if (!head) return;
  const names = cellsOf(head).map((th) => text(th));
  for (const r of rows) {
    if (r === head) continue;
    cellsOf(r).forEach((c, i) => {
      if (names[i]) c.attributes['data-label'] = names[i];
    });
  }
}

export interface TableWords {
  /** "Scroll sideways for more": drawn by CSS from data-hint, so it is not page text */
  scrollHint: string;
}

export function enhanceTables(root: El, words: TableWords) {
  for (const table of all(root).filter((e) => e.name === 'table')) {
    if (closest(table, (p) => hasClass(p, 'table-box'))) continue;
    const rows = all(table).filter((e) => e.name === 'tr');
    markNumeric(table, rows);
    const cols = Math.max(0, ...rows.map((r) => cellsOf(r).reduce((n, c) => n + spanOf(c), 0)));
    const label = text(kids(table).find((k) => k.name === 'caption') ?? all(table).find((e) => e.name === 'th') ?? table).slice(0, 80) || 'Table';
    const stacked = !!closest(table, (p) => hasClass(p, 'table-stack'));
    if (stacked) stackLabels(rows);
    const cls = ['table-box', cols >= 4 && 'table-box--wide', cols >= 3 && 'table-box--sticky', stacked && 'table-box--stack'].filter(Boolean).join(' ');
    // a stack wrapper holds only the table: the box replaces the table inside it
    replaceWith(
      table,
      `<div class="${cls}" data-table-box><span class="table-box__hint" data-hint="${escapeAttr(words.scrollHint)}" aria-hidden="true"></span><div class="table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(label)}">${render(table)}</div></div>`,
    );
  }
}

