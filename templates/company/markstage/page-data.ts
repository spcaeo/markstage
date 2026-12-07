// Data the article block pack reads in the editor (pageData() in blocks/site.ts): the icons and the words the site's
// build puts around the article boxes, made with the site's own helpers so the canvas matches the page.
import { iconSvg } from '../src/components/ui/icons';
import { siteSettingsSync } from './site-words';
import { t } from '../src/i18n';

export default function pageData() {
  const icons = Object.fromEntries(
    (
      [
        ['phone-call', 20],
        ['rocket', 20],
        ['file-text', 20],
        ['sparkles', 20],
        ['arrow-right', 16],
        ['chevrons-up-down', 14],
        ['play', 28],
      ] as const
    ).map(([name, size]) => [name, iconSvg(name, size)]),
  );
  return {
    icons,
    ui: {
      ctaTrust: siteSettingsSync().trust.slice(0, 2).join(' · '),
      faqCount: t('article.faqCount', { n: '{n}' }),
      faqExpand: t('article.faqExpand'),
      faqCollapse: t('article.faqCollapse'),
      onThisPage: t('chrome.onThisPage'),
      minRead: t('article.minRead', { n: '{n}' }),
    },
  };
}
