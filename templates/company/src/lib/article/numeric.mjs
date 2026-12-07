// Numeric table columns: a column whose every non-empty body cell is a number is right-aligned with tabular digits.
// A number may carry a sign, a currency, thousands separators, decimals, a trailing + ("850+"), a % or a unit ("GB",
// "k", "/mo", "users"), or be a score out of a number ("4.5/5"), and may be followed by one parenthetical number
// ("$540 ($45/mo)"). A number in parentheses alone ("(12)") is one too. Dashes, "N/A" and an empty cell are neutral.
// Anything else ("Free", "10-20", "$9 billed yearly") makes the column mixed: it stays left-aligned.

const NEUTRAL = /^(?:|—|–|-|n\/?a)$/i;
const AMOUNT =
  '(?:[±+\\-–−]\\s?)?' +
  '(?:(?:CA|US|C|A)?\\$\\s?|€\\s?|£\\s?)?' +
  '(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?|\\.\\d+)' +
  '\\+?' +
  '(?:\\s?(?:%|k|K|M|B|bn|x|×|GB|MB|TB|KB|ms|s))?' +
  '(?:\\s?(?:€|£))?' +
  '(?:\\s(?:USD|CAD|EUR|GBP))?' +
  '(?:\\s?/\\s?(?:[A-Za-z]+(?:\\s?/\\s?[A-Za-z]+)?|\\d+(?:\\.\\d+)?))?' +
  '(?:\\s(?:users?|seats?|members?|hours?|hrs?|minutes?|mins?|days?|weeks?|months?|years?|items?|boards?|records?|rows?|columns?|GB|MB|TB))?';
// an amount, optionally followed by one parenthetical amount ("$540 ($45/mo)"), or an amount in parentheses ("(12)")
const NUMBER = new RegExp(`^(?:${AMOUNT}(?:\\s?\\(${AMOUNT}\\))?|\\(${AMOUNT}\\))$`);

/** The cell's text as the reader sees it: spaces of every kind collapsed, trimmed. */
export const cellText = (/** @type {string} */ t) => t.replace(/[\s   ]+/g, ' ').trim();

/** 'number', 'neutral' or 'text'. */
export function cellKind(/** @type {string} */ raw) {
  const t = cellText(raw);
  if (NEUTRAL.test(t)) return 'neutral';
  return NUMBER.test(t) ? 'number' : 'text';
}

/**
 * The numeric columns of a table's body.
 * @param {{ text: string, span?: number, explicit?: boolean }[][]} body rows of body cells (header rows left out)
 * @param {Set<number>} [explicit] columns the author aligned (markdown :--- / ---:): never marked
 * @returns {Set<number>}
 */
export function numericColumns(body, explicit = new Set()) {
  /** @type {Map<number, 'number' | 'mixed'>} */
  const state = new Map();
  for (const row of body) {
    let col = 0;
    for (const cell of row) {
      const span = cell.span ?? 1;
      if (span > 1 || cell.explicit) {
        for (let i = 0; i < span; i++) state.set(col + i, 'mixed');
      } else {
        const kind = cellKind(cell.text);
        if (kind === 'text') state.set(col, 'mixed');
        else if (kind === 'number' && state.get(col) !== 'mixed') state.set(col, 'number');
      }
      col += span;
    }
  }
  return new Set([...state].filter(([c, s]) => s === 'number' && !explicit.has(c)).map(([c]) => c));
}
