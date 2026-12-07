// The key-number tiles: a box without text to type into. Its settings are edited in the side panel (panels.ts); a
// click selects the whole box.
import { AtomView, BoxView, el } from '@markstage/editor/pack';

/** <div class="stats"> of <p class="stat"><span class="stat__num">N</span> <span class="stat__label">L</span></p> */
export class StatsView extends AtomView {
  dom = el('div', 'stats');
  constructor(...a: ConstructorParameters<typeof BoxView>) {
    super(...a);
    this.render();
  }
  render() {
    const rows: { num?: string; label?: string }[] = this.node.attrs.stats ?? [];
    this.dom.replaceChildren(
      ...rows.map((r) => {
        const p = el('p', 'stat');
        const num = el('strong', 'stat__num');
        num.textContent = r.num ?? '';
        const label = el('span', 'stat__label');
        label.textContent = r.label ?? '';
        p.append(num, ' ', label);
        return p;
      }),
    );
    if (!rows.length) this.dom.append(el('p', 'ms-empty', 'No figures yet: add them in the panel.'));
  }
}
