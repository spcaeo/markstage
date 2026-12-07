// Node views of the boxes with text inside: each draws the DOM the site's build makes (lib/article/parts.ts), with the
// editable text where the site has its text, so article-parts.css styles it the same.
import { BoxView, chrome, el, field } from '@markstage/editor/pack';
import { calloutIcon, faqCount, icon, ui } from '../site';

/** <aside class="takeaways">: the "Key takeaways" label, then the blocks. */
export class TakeawaysView extends BoxView {
  dom = el('aside', 'takeaways');
  contentDOM = el('div', 'ms-flow');
  constructor(...a: ConstructorParameters<typeof BoxView>) {
    super(...a);
    this.dom.setAttribute('aria-label', 'Key takeaways');
    this.dom.append(chrome('p', undefined, '<strong>Key takeaways</strong>'), this.contentDOM);
  }
  render() {}
}

/** The call-to-action card: icon, heading, text, button with arrow and trust line. */
export class CalloutView extends BoxView {
  dom = el('div', 'callout callout--card');
  private iconEl = chrome('span', 'callout__icon');
  private heading = el('strong');
  contentDOM = el('p');
  private button = el('a', 'button');
  private buttonText = el('span');
  private syncHeading: () => void;
  private syncButton: () => void;

  constructor(...a: ConstructorParameters<typeof BoxView>) {
    super(...a);
    // revealed on scroll on the page (motion area): here as a reader finds it once scrolled to
    this.dom.dataset.reveal = '';
    this.dom.classList.add('is-in');
    const head = chrome('p', 'callout-heading');
    head.append(this.heading);
    const action = chrome('p', 'callout-action');
    this.button.append(this.buttonText, el('span', 'callout__arrow', icon('arrow-right')));
    this.button.addEventListener('click', (e) => e.preventDefault());
    action.append(this.button, el('span', 'callout__trust', ui.ctaTrust));
    this.dom.append(this.iconEl, head, this.contentDOM, action);
    this.syncHeading = field(this.heading, {
      get: () => this.node.attrs.heading ?? '',
      set: (v) => this.setAttrs({ heading: v }),
      placeholder: 'Heading',
      label: 'Call to action heading',
    });
    this.syncButton = field(this.buttonText, {
      get: () => this.node.attrs.button ?? '',
      set: (v) => this.setAttrs({ button: v }),
      placeholder: 'Button text',
      label: 'Call to action button text',
    });
    this.render();
  }

  render() {
    const { heading, button, href } = this.node.attrs;
    // the build picks the icon from the whole card's text
    const svg = calloutIcon(`${heading} ${this.node.textContent} ${button}`);
    if (this.iconEl.innerHTML !== svg) this.iconEl.innerHTML = svg;
    if (href) this.button.setAttribute('href', href);
    else this.button.removeAttribute('href');
    this.syncHeading();
    this.syncButton();
  }
}

/** A run of FAQs as the site draws it: one block with the count bar. */
export class FaqGroupView extends BoxView {
  dom = el('div', 'ms-faqwrap');
  contentDOM = el('div', 'ms-flow');
  private count = el('span', 'mono-label');

  constructor(...a: ConstructorParameters<typeof BoxView>) {
    super(...a);
    const faq = el('div', 'faq');
    const bar = chrome('div', 'faq__bar');
    const all = el('button', 'faq__all', `${icon('chevrons-up-down')}<span>${ui.faqExpand}</span>`);
    all.type = 'button';
    all.dataset.msUi = '';
    all.addEventListener('mousedown', (e) => e.preventDefault());
    all.addEventListener('click', () => {
      const items = [...this.contentDOM.querySelectorAll<HTMLDetailsElement>(':scope > details')];
      const open = !items.every((d) => d.open);
      for (const d of items) d.open = open;
      all.querySelector('span')!.textContent = open ? ui.faqCollapse : ui.faqExpand;
    });
    bar.append(this.count, all);
    faq.append(bar, this.contentDOM);
    this.dom.append(faq);
    this.render();
  }
  render() {
    this.count.textContent = faqCount(this.node.childCount);
  }
}

/** One FAQ: a <details> that starts closed, as on the site. A click on its question opens it (and edits the
 *  question); the round + / x button on the right opens and closes it. */
export class FaqView extends BoxView {
  dom = el('details') as HTMLDetailsElement;
  contentDOM = this.dom;
  constructor(...a: ConstructorParameters<typeof BoxView>) {
    super(...a);
    // a new, empty answer is open so it can be written
    this.dom.open = this.node.childCount > 1 && this.node.lastChild?.textContent === 'The answer.';
  }
  render() {}
  ignoreMutation(m: { type: string; target: Node }) {
    return m.type === 'attributes' && m.target === this.dom;
  }
}
