// The site's settings as a real page (docs/SETTINGS-PAGE.md): the one entry that holds what every page shares (config
// `settings: { collection, entry, page, parts }`) is opened on the page that shows it, with its named parts (the header,
// the footer, the pop-ups) where the sections of an ordinary page would be: a list of parts to pick from, a part's
// fields in the side panel, and the fields of the page that sit inside a part edited where they stand. There is nothing
// to add, move or delete: the parts are the config's.
import { h } from '../panel-form';
import type { SettingsPart } from '../settings-page';

export { settingsPageOf } from '../settings-page';

/** Which part a field path is in (its first key), or null. */
export function partIndexOf(parts: SettingsPart[], path: string): number | null {
  const key = path.split('.')[0];
  const i = parts.findIndex((p) => p.key === key);
  return i < 0 ? null : i;
}

export interface PartsOutlineOpts {
  parts: SettingsPart[];
  selected: () => number | null;
  select: (index: number | null) => void;
}

/** The list of parts, where an ordinary page has its list of sections. */
export class PartsOutline {
  readonly el: HTMLElement;
  private list = h('div', 'msp-outline__list');

  constructor(private o: PartsOutlineOpts) {
    this.el = h('nav', 'msp-outline');
    this.el.setAttribute('aria-label', 'Parts shared by every page');
    this.el.append(h('h2', 'msp-outline__title', 'On every page'), this.list);
  }

  draw(): void {
    const sel = this.o.selected();
    this.list.replaceChildren(
      ...this.o.parts.map((p, i) => {
        const row = h('div', `msp-sec${i === sel ? ' is-selected' : ''}`);
        const b = h('button', 'msp-sec__main');
        b.type = 'button';
        b.dataset.part = p.key;
        if (i === sel) b.setAttribute('aria-current', 'true');
        const text = h('span', 'msp-sec__txt');
        text.append(Object.assign(h('span', 'msp-sec__title'), { textContent: p.label }));
        b.append(text);
        b.addEventListener('click', () => this.o.select(i === this.o.selected() ? null : i));
        row.append(b);
        return row;
      }),
    );
  }

  destroy(): void {}

  /** A Library item cannot be dropped here: there are no sections. */
  libItem(): undefined {
    return undefined;
  }
}
