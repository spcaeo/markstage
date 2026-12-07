// Preview cards for text links in <main>. A link to a post, a page, a topic or an author shows that target (data from
// /link-cards.json, fetched once on first use); a link to another site shows its domain and full address with copy and
// open buttons. Hover or focus opens the card, leaving or Escape closes it; on a touch screen the first tap opens it
// and a second tap follows the link. The links' addresses, text and attributes are never changed.
// Which links qualify is lib/article/link-marker.mjs, the same rule base.css draws the small boxed + with.
import { LC_LINKS } from '../../lib/article/link-marker.mjs';

/** k: kind (p post, g page, c topic, a author), g: tag label, t: title, e: description, d: date, i: image */
type CardData = { k: 'p' | 'g' | 'c' | 'a'; g: string; t: string; e?: string; d?: string; i?: string };
type Target = { kind: 'int'; path: string; href: string } | { kind: 'ext'; url: URL };

let mapPromise: Promise<Record<string, CardData>> | undefined;
const loadMap = (url: string) =>
  (mapPromise ??= fetch(url)
    .then((r): Promise<Record<string, CardData>> | Record<string, CardData> => (r.ok ? r.json() : {}))
    .catch(() => ({})));

/** '/en-gb/blog/' -> '/blog/': the index is keyed by root paths. */
const stripLocale = (path: string, prefixes: string[]) => {
  const p = prefixes.find((x) => path === x || path.startsWith(`${x}/`));
  return p ? path.slice(p.length) || '/' : path;
};

function targetOf(a: HTMLAnchorElement, prefixes: string[]): Target | null {
  const raw = a.getAttribute('href') ?? '';
  if (!raw || raw.startsWith('#') || a.hasAttribute('data-cta') || a.classList.contains('button') || (a.querySelector('img') && !a.textContent?.trim())) return null;
  let url: URL;
  try {
    url = new URL(raw, location.href);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.origin !== location.origin) return { kind: 'ext', url };
  if (url.pathname === location.pathname) return null; // the same page, including #fragments
  const bare = stripLocale(url.pathname, prefixes);
  return { kind: 'int', path: bare.endsWith('/') ? bare : `${bare}/`, href: url.pathname + url.search };
}

export function initLinkCards(): void {
  const card = document.querySelector<HTMLElement>('[data-lc-card]');
  if (!card) return;
  const prefixes = (card.dataset.lcPrefixes ?? '').split(',').filter(Boolean);
  const links = [...document.querySelectorAll<HTMLAnchorElement>(LC_LINKS)];
  const $ = <T extends HTMLElement>(sel: string) => card.querySelector<T>(sel)!;
  const word = (name: string, vars: Record<string, string> = {}) =>
    (card.dataset[name] ?? '').replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
  const intBox = $('[data-lc-int]');
  const extBox = $('[data-lc-ext]');
  const media = $('[data-lc-media]');
  // the preview picture is made on the first fill that has one: the page carries no <img> without a source
  let img: HTMLImageElement | null = null;
  const picture = (src: string) => {
    if (!img) {
      img = document.createElement('img');
      img.alt = '';
      img.setAttribute('role', 'presentation');
      img.width = 96;
      img.height = 64;
      img.decoding = 'async';
      img.addEventListener('load', () => current && place(current));
      media.append(img);
    }
    img.src = src;
  };
  // the "Read" link is a <span> in the HTML and becomes an <a> once it has a target
  let go: HTMLAnchorElement | null = null;
  const goTo = (href: string) => {
    if (!go) {
      const slot = $('[data-lc-go]');
      go = document.createElement('a');
      for (const at of slot.attributes) go.setAttribute(at.name, at.value);
      go.append(...slot.childNodes);
      slot.replaceWith(go);
    }
    go.href = href;
  };
  const urlText = $('[data-lc-url]');
  const copyBtn = $<HTMLButtonElement>('[data-lc-copy]');
  let openBtn = $('[data-lc-open]');
  const openTo = (href: string) => {
    if (!(openBtn instanceof HTMLAnchorElement)) {
      const a = document.createElement('a');
      for (const at of openBtn.attributes) a.setAttribute(at.name, at.value);
      a.target = '_blank';
      a.rel = 'noopener';
      a.append(...openBtn.childNodes);
      openBtn.replaceWith(a);
      openBtn = a;
    }
    (openBtn as HTMLAnchorElement).href = href;
  };
  // the card's copy button is the site's one copy control: ui/copy-open.ts does the copying and shows the tick

  const hasPopover = typeof card.showPopover === 'function' && typeof card.hidePopover === 'function';
  const touch = matchMedia('(hover: none)');
  let current: HTMLAnchorElement | null = null;
  let showTimer = 0;
  let hideTimer = 0;
  let token = 0;
  let quiet: HTMLAnchorElement | null = null; // focus returned by Escape must not reopen the card

  const place = (a: HTMLAnchorElement) => {
    const margin = 12;
    const rects = a.getClientRects();
    const r = a.getBoundingClientRect();
    const last = rects.length ? rects[rects.length - 1] : r;
    const left = Math.max(margin, Math.min(last.left - 8, innerWidth - card.offsetWidth - margin));
    // below the link; above it when there is no room below; always inside the window
    let top = last.bottom + 8;
    if (top + card.offsetHeight > innerHeight - margin) top = r.top - card.offsetHeight - 8;
    top = Math.max(margin, Math.min(top, innerHeight - card.offsetHeight - margin));
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  };

  const hide = () => {
    clearTimeout(showTimer);
    if (!current) return;
    current.removeAttribute('aria-describedby');
    current = null;
    card.classList.remove('is-shown');
    card.hidden = true;
    if (hasPopover && card.matches(':popover-open')) card.hidePopover();
  };

  const fill = async (t: Target): Promise<boolean> => {
    if (t.kind === 'ext') {
      intBox.hidden = true;
      extBox.hidden = false;
      $('[data-lc-domain]').textContent = t.url.hostname.replace(/^www\./, '');
      urlText.textContent = t.url.href;
      copyBtn.dataset.copy = t.url.href;
      copyBtn.setAttribute('aria-label', word('wCopy', { name: t.url.href }));
      openTo(t.url.href);
      openBtn.setAttribute('aria-label', word('wOpen', { name: t.url.hostname }));
      return true;
    }
    const data = (await loadMap(card.dataset.lcIndex ?? '/link-cards.json'))[t.path];
    if (!data) return false;
    extBox.hidden = true;
    intBox.hidden = false;
    $('[data-lc-tag]').textContent = data.g;
    $('[data-lc-title]').textContent = data.t;
    $('[data-lc-desc]').textContent = data.e ?? '';
    $('[data-lc-date]').textContent = data.d ?? '';
    $('[data-lc-go-text]').textContent = word(data.k === 'p' ? 'wRead' : 'wOpenPage');
    // "Read" says what, the hidden name says which
    $('[data-lc-go-name]').textContent = `: ${data.t}`;
    goTo(t.href);
    media.hidden = !data.i;
    if (data.i) picture(data.i);
    return true;
  };

  const show = async (a: HTMLAnchorElement) => {
    clearTimeout(hideTimer);
    if (current === a) return;
    const t = targetOf(a, prefixes);
    if (!t) return hide();
    const mine = ++token;
    if (!(await fill(t)) || mine !== token) return;
    current?.removeAttribute('aria-describedby');
    current = a;
    // the card sits right after its link so Tab reaches its buttons; it is fixed-position, so nothing moves
    a.after(card);
    a.setAttribute('aria-describedby', 'lc-card');
    card.hidden = false;
    // the top layer (popover="manual") keeps it above every card, transform and overflow on the page
    if (hasPopover && !card.matches(':popover-open')) card.showPopover();
    place(a);
    requestAnimationFrame(() => card.classList.add('is-shown'));
  };

  const scheduleHide = () => {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hide, 160);
  };

  const wired = new WeakSet<HTMLAnchorElement>();
  const wire = (a: HTMLAnchorElement) => {
    if (wired.has(a)) return;
    wired.add(a);
    a.addEventListener('mouseenter', () => {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
      showTimer = window.setTimeout(() => show(a), 120);
    });
    a.addEventListener('mouseleave', scheduleHide);
    a.addEventListener('focus', () => {
      if (quiet === a) quiet = null;
      else show(a);
    });
    a.addEventListener('blur', (e) => {
      if (!card.contains(e.relatedTarget as Node | null)) scheduleHide();
    });
    a.addEventListener('click', (e) => {
      if (touch.matches && current !== a && targetOf(a, prefixes)) {
        e.preventDefault();
        show(a);
      }
    });
  };
  links.forEach(wire);
  card.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  card.addEventListener('mouseleave', scheduleHide);
  card.addEventListener('focusout', (e) => {
    const next = e.relatedTarget as Node | null;
    if (!card.contains(next) && next !== current) scheduleHide();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) {
      const a = current;
      hide();
      quiet = a;
      a.focus({ preventScroll: true });
      clearTimeout(showTimer);
      token++;
    }
  });
  // touch: tapping elsewhere closes
  document.addEventListener('click', (e) => {
    if (current && !card.contains(e.target as Node) && !current.contains(e.target as Node)) hide();
  });
  // follows its link while it is on screen and closes when the link has scrolled out of view
  addEventListener(
    'scroll',
    () => {
      if (!current) return;
      const r = current.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) hide();
      else place(current);
    },
    { passive: true },
  );
  addEventListener('resize', hide, { passive: true });
}
