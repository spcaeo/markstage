// The Sitemap and robots.txt part of Settings → Search & AI (#/settings/search-ai): a switch for the sitemap (with the
// address it makes, and a second switch for pictures), a switch for robots.txt, the AI crawlers it can ask to stay away
// (each by who runs it and what it does, in plain words), and paths to keep every crawler out of. docs/HEAD-KIT.md
// "Sitemap and robots.txt". The server's refusal of a path shows under the box.
import { copyable, siteUrl } from '../../copy';
import { h, ht } from '../../panel-form';
import type { CrawlDraft } from './crawl-draft';
import type { HeadDoc } from './doc';
import { switchRow, uid } from './fields';

export { type CrawlDraft, crawlDraftOf, robotsRaw, sitemapRaw } from './crawl-draft';

function address(what: string, path: string): HTMLElement {
  const url = siteUrl(path);
  const box = h('ul', 'ms-hk__addrs');
  const li = h('li');
  li.append(ht('span', 'ms-hk__what', `${what}: `), copyable(url, { label: `the address of ${what}`, open: url }));
  box.append(li);
  return box;
}

export function crawlSection(o: { doc: HeadDoc; draft: CrawlDraft; edit: boolean; errors: Map<string, string>; changed: () => void; redraw: () => void }): HTMLElement {
  const { doc, draft, edit, errors, changed, redraw } = o;
  const sec = h('section', 'ms-locks__group');
  sec.dataset.part = 'crawl';
  sec.append(h('h3', 'ms-locks__h', 'Sitemap and robots.txt'), ht('p', 'ms-locks__lead', 'Two files search engines read first. The sitemap lists every page that is live and meant to be found; robots.txt says who may read the site. Markstage writes both when the site is built, and never over a file your site already has.'));
  const rows = h('div', 'ms-locks__rows ms-hk__switches');
  const map = switchRow({
    label: 'A sitemap',
    hint: 'A list of your pages for search engines, with the day each last changed. Pages hidden from search engines, drafts, protected pages, redirects and the not-found page are left out.',
    checked: draft.sitemap,
    disabled: !edit,
    onChange: (on) => ((draft.sitemap = on), changed(), redraw()),
  });
  if (draft.sitemap) {
    map.extra.append(address('Sitemap', '/sitemap.xml'));
    const pics = switchRow({ label: 'List pictures too', hint: 'Adds each page’s share picture and the pictures with alt text in its content, so image search can find them.', checked: draft.images, disabled: !edit, onChange: (on) => ((draft.images = on), changed()) });
    map.extra.append(pics.row);
  }
  rows.append(map.row);
  const bots = switchRow({
    label: 'A robots.txt file',
    hint: 'Tells crawlers what they may read, and where the sitemap is. Without it every crawler may read everything.',
    checked: draft.robots,
    disabled: !edit,
    onChange: (on) => ((draft.robots = on), changed(), redraw()),
  });
  if (draft.robots) {
    bots.extra.append(address('robots.txt', '/robots.txt'));
    bots.extra.append(aiList(doc, draft, edit, changed), pathBox(draft, edit, errors, changed));
  }
  rows.append(bots.row);
  sec.append(rows);
  return sec;
}

/** The AI crawlers: one checkbox each, "Keep out": who runs it and what it does under its name. */
function aiList(doc: HeadDoc, draft: CrawlDraft, edit: boolean, changed: () => void): HTMLElement {
  const box = h('fieldset', 'ms-hk__radios ms-hk__ai');
  box.append(ht('legend', 'ms-hk__label', 'Ask these AI crawlers to stay out'));
  box.append(ht('p', 'ms-hk__hint', 'A tick asks that crawler not to read the site. It is a request, not a lock: well-behaved crawlers obey it. Search engines are not affected.'));
  for (const c of doc.crawlers ?? []) {
    const l = h('label', 'ms-hk__radio');
    const r = Object.assign(h('input'), { type: 'checkbox', checked: draft.blockAi.includes(c.id), disabled: !edit });
    r.dataset.crawler = c.id;
    r.addEventListener('change', () => {
      draft.blockAi = r.checked ? [...draft.blockAi, c.id] : draft.blockAi.filter((x) => x !== c.id);
      changed();
    });
    l.append(r, ht('span', '', `${c.by}’s ${c.agent}: ${c.what}`));
    box.append(l);
  }
  return box;
}

/** Paths to keep every crawler out of: one per line. */
function pathBox(draft: CrawlDraft, edit: boolean, errors: Map<string, string>, changed: () => void): HTMLElement {
  const field = h('div', 'ms-hk__field');
  const id = uid('ms-hk-in');
  const label = ht('label', 'ms-hk__label', 'Keep every crawler out of these paths');
  label.htmlFor = id;
  const area = Object.assign(h('textarea', 'ms-input ms-input--code ms-input--area'), { id, value: draft.disallow, placeholder: '/private/', rows: 3, disabled: !edit });
  area.spellcheck = false;
  area.dataset.crawl = 'disallow';
  const hint = ht('p', 'ms-hk__hint', 'One path per line, starting with /, such as /private/. Do not list a page you want hidden from search results: write noindex on the page instead, or a crawler never sees it.');
  hint.id = `${id}-hint`;
  const msg = h('p', 'ms-hk__msg');
  msg.id = `${id}-msg`;
  msg.setAttribute('aria-live', 'polite');
  const show = (m: string) => {
    msg.textContent = m;
    area.setAttribute('aria-invalid', String(!!m));
    area.setAttribute('aria-describedby', m ? `${hint.id} ${msg.id}` : hint.id);
  };
  show([...errors].filter(([p]) => p.startsWith('robots.disallow')).map(([, m]) => m).join(' '));
  area.addEventListener('input', () => {
    draft.disallow = area.value;
    show('');
    changed();
  });
  field.append(label, area, hint, msg);
  return field;
}
