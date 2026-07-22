import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../src/shared/settings";

describe("normalizeSettings", () => {
  it("returns complete defaults for missing data", () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid preferences and clamps unsafe numeric values", () => {
    const settings = normalizeSettings({
      enabled: false,
      sourceLanguage: "ja",
      targetLanguage: "zh-Hant",
      displayMode: "translated",
      originalColor: "#ABCDEF",
      originalFontSize: 200,
      backgroundOpacity: -3,
      subtitlePositionX: -20,
      subtitlePositionY: 120,
      fontWeight: 700,
    });

    expect(settings).toMatchObject({
      enabled: false,
      sourceLanguage: "ja",
      targetLanguage: "zh-Hant",
      displayMode: "translated",
      originalColor: "#abcdef",
      originalFontSize: 48,
      backgroundOpacity: 0,
      subtitlePositionX: 0,
      subtitlePositionY: 100,
      fontWeight: 700,
    });
  });

  it("migrates the former bottom offset to a vertical drag position", () => {
    expect(normalizeSettings({ verticalPosition: 22 })).toMatchObject({
      subtitlePositionX: 50,
      subtitlePositionY: 78,
    });
  });

  it("rejects malformed enum, language, color, and weight values", () => {
    const settings = normalizeSettings({
      sourceLanguage: "javascript:alert(1)",
      displayMode: "sideways",
      translationColor: "red",
      fontWeight: 900,
    });

    expect(settings.sourceLanguage).toBe(DEFAULT_SETTINGS.sourceLanguage);
    expect(settings.displayMode).toBe(DEFAULT_SETTINGS.displayMode);
    expect(settings.translationColor).toBe(DEFAULT_SETTINGS.translationColor);
    expect(settings.fontWeight).toBe(DEFAULT_SETTINGS.fontWeight);
  });

  it("normalizes history panel appearance and layout preferences", () => {
    const settings = normalizeSettings({
      historyPanelEnabled: true,
      historyPanelPositionX: -8,
      historyPanelPositionY: 140,
      historyPanelWidth: 5,
      historyPanelHeight: 250,
      historyOriginalColor: "#ABCDEF",
      historyTranslationColor: "not-a-color",
      historyOriginalFontSize: 99,
      historyTranslationFontSize: 2,
      historyBackgroundOpacity: 4,
      historyLineSpacing: -1,
    });

    expect(settings).toMatchObject({
      historyPanelEnabled: true,
      historyPanelPositionX: 0,
      historyPanelPositionY: 100,
      historyPanelWidth: 20,
      historyPanelHeight: 100,
      historyOriginalColor: "#abcdef",
      historyTranslationColor: DEFAULT_SETTINGS.historyTranslationColor,
      historyOriginalFontSize: 32,
      historyTranslationFontSize: 12,
      historyBackgroundOpacity: 0.95,
      historyLineSpacing: 0,
    });
  });
});
