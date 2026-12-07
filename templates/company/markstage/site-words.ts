// The site's trust words for the editor page, read from the settings file (the editor's page-data module cannot use
// Astro's content layer).
import settings from '../src/content/settings/site.json';

export const siteSettingsSync = () => ({ trust: (settings as { trust?: string[] }).trust ?? [] });
