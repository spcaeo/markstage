// "Search and sharing" of a page (JSON): the Google result and the social card with their live previews, drawn in the
// pages editor's panel from the collection's `seo` and `social` settings (config, docs/CONFIG.md "Page settings").
// The same previews and fallbacks as an article's Post settings (settings/previews.ts): an empty card title falls back
// to the search title, then the page's title; an empty card description to the search description. Edits are pending
// changes of the page model like any other (⌘S saves them, ⌘Z takes them back).
import { seoField, socialField } from '../settings/previews';
import type { FieldCtx } from '../settings/fields';
import type { FrontmatterEdits } from '../settings/state';
import type { PageModel } from './model';
import { pageSettings } from './settings';

export interface SeoKeys {
  title: string;
  description: string;
  label?: string;
}
export interface SocialKeys {
  title: string;
  description: string;
  image: string;
  label?: string;
}
export interface PageSettingKeys {
  seo: SeoKeys | null;
  social: SocialKeys | null;
}

/** True when the collection names a search or social setting for its pages. */
export const hasSharing = (k: PageSettingKeys | undefined | null): k is PageSettingKeys => !!k && !!(k.seo || k.social);

/** The settings fields' context over the page model: the same get / set the Post settings use, a page's access rules. */
export function sharingCtx(o: { model: PageModel; saved: () => Record<string, unknown>; url: string | null; mediaUrl: (src: string) => string }): FieldCtx {
  const edits = pageSettings(o.model, o.saved);
  const bridge = {
    get: (p: string) => edits.get(p),
    set: (p: string, v: unknown) => edits.set(p, v),
    may: (p: string) => o.model.may(p),
    group: (fn: () => void) => fn(),
    onChange: (fn: (p: string | null) => void) => edits.onChange(fn),
    get isDirty() {
      return edits.isDirty;
    },
  } as unknown as FrontmatterEdits;
  return { edits: bridge, url: () => o.url, media: o.mediaUrl, choices: async () => [], tags: async () => [] };
}

/** Draws the Google result and the social card into `el`; returns what keeps them in step with the page's values. */
export function drawSharing(el: HTMLElement, keys: PageSettingKeys, ctx: FieldCtx, titleKey: string): { syncs: (() => void)[]; focus: () => void } {
  const syncs: (() => void)[] = [];
  let focus = () => {};
  const fb = { title: titleKey, seoTitle: keys.seo?.title, seoDescription: keys.seo?.description, imageHint: 'Empty: the site’s default share picture is used.' };
  if (keys.seo) {
    const f = seoField({ label: keys.seo.label ?? 'Search engines', title: keys.seo.title, description: keys.seo.description }, ctx, fb);
    f.el.dataset.setting = 'seo';
    el.append(f.el);
    syncs.push(f.sync);
    focus = f.focus;
  }
  if (keys.social) {
    const f = socialField({ label: keys.social.label ?? 'Social card', title: keys.social.title, description: keys.social.description, image: keys.social.image }, ctx, fb);
    f.el.dataset.setting = 'social';
    el.append(f.el);
    syncs.push(f.sync);
    if (!keys.seo) focus = f.focus;
  }
  return { syncs, focus: () => focus() };
}
