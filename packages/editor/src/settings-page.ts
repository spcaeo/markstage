// The site's settings as a real page (config `settings: { collection, entry, page, parts }`, docs/SETTINGS-PAGE.md):
// which entry it is, and the page that shows what it holds. The pages editor draws its parts (pages/parts.ts).
import type { Entry } from './api';
import { config } from './runtime';

export interface SettingsPart {
  key: string;
  label: string;
}
export interface SettingsPage {
  collection: string;
  entry: string;
  page: string;
  parts: SettingsPart[];
}

/** The settings page when `collection/id` is the settings entry, else null. */
export function settingsPageOf(collection: string, id: string): SettingsPage | null {
  const s = config().settings;
  return s && s.collection === collection && s.entry === id ? s : null;
}

/** The settings entry with the page that shows it as its address (the entry itself has none), else `e` as it is. */
export function withPage(e: Entry): Entry {
  const s = settingsPageOf(e.collection, e.id);
  return s && !e.url ? { ...e, url: s.page } : e;
}
