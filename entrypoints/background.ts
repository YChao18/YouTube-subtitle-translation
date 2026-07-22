import { defineBackground } from "wxt/utils/define-background";
import { browser } from "wxt/browser";
import { SETTINGS_KEY } from "../src/shared/settings";
import { ensureDefaultSettings, loadSettings, saveSettings } from "../src/shared/storage";

async function updateBadge(enabled: boolean): Promise<void> {
  await browser.action.setBadgeBackgroundColor({ color: enabled ? "#0891b2" : "#64748b" });
  await browser.action.setBadgeText({ text: enabled ? "ON" : "OFF" });
}

export default defineBackground(() => {
  void ensureDefaultSettings().then((settings) => updateBadge(settings.enabled));

  browser.runtime.onInstalled.addListener(() => {
    void ensureDefaultSettings().then((settings) => updateBadge(settings.enabled));
  });

  browser.commands.onCommand.addListener((command) => {
    if (command !== "toggle-bilingual-subtitles") return;
    void loadSettings().then(async (settings) => {
      const next = await saveSettings({ enabled: !settings.enabled });
      await updateBadge(next.enabled);
    });
  });

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync" || !changes[SETTINGS_KEY]?.newValue) return;
    const enabled = Boolean((changes[SETTINGS_KEY].newValue as { enabled?: unknown }).enabled);
    void updateBadge(enabled);
  });
});
