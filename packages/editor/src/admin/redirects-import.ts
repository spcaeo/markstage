// Import redirects (#/redirects?action=import), docs/REDIRECTS.md "Importing redirects": choose a CSV exported from Rank Math or
// Redirection (or the old-id list the WordPress importer wrote), check it (nothing is written), read what would be added,
// kept and left out, then import it as one change. A row that cannot be a redirect is named with its row number.
import * as api from './api';
import { button, drawer, el, state } from './ui';

const FORMATS: [string, string][] = [
  ['', 'Find out from the file'],
  ['rankmath', 'Rank Math (CSV)'],
  ['redirection', 'Redirection (CSV)'],
  ['ids', 'Old WordPress ids (JSON from the importer)'],
];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The words for what an import did or would do. */
export function summaryOf(r: api.RedirectImport): string {
  const parts = [`${plural(r.counts.added, 'redirect')} ${r.dry ? 'would be added' : 'added'}`];
  if (r.counts.changed) parts.push(`${r.counts.changed} changed to a new address`);
  parts.push(`${r.counts.same} already there`);
  if (r.counts.kept) parts.push(`${r.counts.kept} kept as they were`);
  parts.push(`${r.counts.skipped} left out`);
  return `${parts.join(', ')}.`;
}

export function importDrawer(host: HTMLElement, close: () => void, done: (text: string, job: string | null) => Promise<void>): void {
  const d = drawer(host, 'Import redirects', close);
  let text = '';
  let checked: api.RedirectImport | null = null;
  const result = el('div.ms-adm-importresult', { 'aria-live': 'polite' });
  const file = el('input', { type: 'file', accept: '.csv,.json,.txt,text/csv,application/json', id: 'ms-redir-file' }) as HTMLInputElement;
  const format = el('select.ms-input.ms-adm-select', { id: 'ms-redir-format' }, ...FORMATS.map(([v, l]) => el('option', { value: v }, l))) as HTMLSelectElement;
  const replace = el('input', { type: 'checkbox', id: 'ms-redir-replace' }) as HTMLInputElement;
  const args = (dry: boolean) => ({ ...(format.value ? { format: format.value } : {}), replace: replace.checked, dry });

  const stale = () => {
    checked = null;
    result.replaceChildren();
    go.disabled = true;
  };
  const check = button('Check the file', () => void run(true), { icon: 'search' });
  const go = button('Import', () => void run(false), { kind: 'primary', icon: 'plus' });
  go.disabled = true;
  check.disabled = true;

  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    stale();
    text = f ? await f.text() : '';
    check.disabled = !text;
  });
  format.addEventListener('change', stale);
  replace.addEventListener('change', stale);

  async function run(dry: boolean): Promise<void> {
    const busy = dry ? check : go;
    busy.disabled = true;
    try {
      const r = await api.importRedirects(text, args(dry));
      if (dry) {
        checked = r;
        show(r);
        go.disabled = !r.counts.added && !r.counts.changed;
        (go.lastElementChild as HTMLElement).textContent = `Import ${plural(r.counts.added + r.counts.changed, 'redirect')}`;
      } else await done(`${summaryOf(r)}`, r.job);
    } catch (e) {
      result.replaceChildren(el('p.ms-adm-warnline', { role: 'alert' }, e instanceof Error ? e.message : String(e)));
      go.disabled = true;
    } finally {
      check.disabled = !text;
      if (!dry) go.disabled = !checked;
    }
  }

  function show(r: api.RedirectImport): void {
    const parts: (HTMLElement | null)[] = [el('p', el('strong', summaryOf(r)))];
    if (r.counts.chains) parts.push(el('p.ms-adm-sub', `${plural(r.counts.chains, 'redirect')} will be in a chain. The files the build writes skip the extra hops; the list shows the final address.`));
    for (const [from, to] of r.loops) parts.push(el('p.ms-adm-warnline', { role: 'note' }, `A loop: ${from} leads to ${to}, which leads back. No redirect is written for it.`));
    const list = (title: string, rows: { row?: number | string; from: string; why: string }[]) =>
      rows.length ? el('details', el('summary', `${title} (${rows.length}${rows.length > r.shown ? `, the first ${r.shown} shown` : ''})`), el('ul.ms-adm-importlist', ...rows.map((s) => el('li', el('code', s.from), ` ${typeof s.row === 'number' ? `(row ${s.row}) ` : ''}${s.why}`)))) : null;
    parts.push(list('Left out', r.skipped), list('Kept as they were', r.kept.map((k) => ({ from: k.from, why: `The site sends it to ${k.was}; the file says ${k.to}. Tick “Change” to use the file’s.` }))));
    result.replaceChildren(...parts.filter((x): x is HTMLElement => !!x));
  }

  d.body.append(
    el('p.ms-adm-sub', 'Redirects from an SEO plugin live in its own database table, so a WordPress export file has none. Export them from Rank Math (Redirections, Import & Export) or Redirection (Tools, Import/Export, CSV), then choose the file here. Nothing is written until you press Import.'),
    el('div.ms-field.ms-adm-field', el('label.ms-field__label', { for: 'ms-redir-file' }, 'The file'), file),
    el('div.ms-field.ms-adm-field', el('label.ms-field__label', { for: 'ms-redir-format' }, 'What it is'), format),
    el('label.ms-adm-checkline', replace, el('span', 'Change: also use the file’s new address for an old address the site already redirects elsewhere')),
    el('div.ms-adm-row', check, go),
    result,
  );
  if (!text) result.append(state('empty', 'Choose a file', 'Only a plain old address to a new address is imported. Patterns, switched-off rows and addresses on other sites are named, not lost.'));
}
