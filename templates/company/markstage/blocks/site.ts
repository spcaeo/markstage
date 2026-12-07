// What the site's build adds around the article boxes (lib/article/parts.ts), mirrored for the canvas: the callout's
// icon and trust line and the FAQ bar. Words and icon SVGs come from page-data.ts (the editor page's data), built with
// the site's own i18n and icon helpers.
import { pageData } from '@markstage/editor/pack';

interface SiteData {
  icons: Record<string, string>;
  ui: {
    ctaTrust: string;
    faqCount: string;
    faqExpand: string;
    faqCollapse: string;
    onThisPage: string;
    minRead: string;
  };
}

const data = pageData<SiteData>();
data.icons ??= {};
data.ui ??= {} as SiteData['ui'];

export const ui = data.ui;
export const icon = (name: string) => data.icons[name] ?? '';

/** lib/article/parts.ts CALLOUT_ICONS: the icon picked by what the card says. */
const CALLOUT_ICONS: [RegExp, string][] = [
  [/call|talk|book|consult|help|expert|ask/i, 'phone-call'],
  [/start|launch|plan|roll|ready|begin/i, 'rocket'],
  [/guide|template|checklist|download|read/i, 'file-text'],
];
export const calloutIcon = (text: string) => icon(CALLOUT_ICONS.find(([re]) => re.test(text))?.[1] ?? 'sparkles');

export const faqCount = (n: number) => ui.faqCount.replace('{n}', String(n));

/** The data-count of a key figure and its decimals, as markdown.mjs prints them. */
export const statCount = (num: string) => num.replace(/[^\d.]/g, '');
