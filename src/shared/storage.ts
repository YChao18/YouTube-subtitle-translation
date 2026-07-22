import { browser } from "wxt/browser";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  SETTINGS_KEY,
  type SubtitleSettings,
} from "./settings";

export async function loadSettings(): Promise<SubtitleSettings> {
  const stored = await browser.storage.sync.get(SETTINGS_KEY);
  return normalizeSettings(stored[SETTINGS_KEY]);
}

export async function saveSettings(patch: Partial<SubtitleSettings>): Promise<SubtitleSettings> {
  const current = await loadSettings();
  const next = normalizeSettings({ ...current, ...patch });
  await browser.storage.sync.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function ensureDefaultSettings(): Promise<SubtitleSettings> {
  const stored = await browser.storage.sync.get(SETTINGS_KEY);
  if (stored[SETTINGS_KEY] !== undefined) return normalizeSettings(stored[SETTINGS_KEY]);

  const defaults = normalizeSettings(DEFAULT_SETTINGS);
  await browser.storage.sync.set({ [SETTINGS_KEY]: defaults });
  return defaults;
}
