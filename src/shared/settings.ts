export const SETTINGS_KEY = "settings";

export type DisplayMode = "bilingual" | "translated" | "original";
export type SubtitleFontWeight = 400 | 500 | 600 | 700;

export interface SubtitlePosition {
  subtitlePositionX: number;
  subtitlePositionY: number;
}

export interface HistoryPanelLayout {
  historyPanelPositionX: number;
  historyPanelPositionY: number;
  historyPanelWidth: number;
  historyPanelHeight: number;
}

export interface SubtitleSettings extends SubtitlePosition, HistoryPanelLayout {
  enabled: boolean;
  sourceLanguage: string;
  targetLanguage: string;
  displayMode: DisplayMode;
  translationFirst: boolean;
  originalColor: string;
  translationColor: string;
  originalFontSize: number;
  translationFontSize: number;
  backgroundColor: string;
  backgroundOpacity: number;
  fontWeight: SubtitleFontWeight;
  lineSpacing: number;
  maxWidth: number;
  hideNativeCaptions: boolean;
  historyPanelEnabled: boolean;
  historyOriginalColor: string;
  historyTranslationColor: string;
  historyOriginalFontSize: number;
  historyTranslationFontSize: number;
  historyBackgroundOpacity: number;
  historyLineSpacing: number;
}

export const DEFAULT_SETTINGS: Readonly<SubtitleSettings> = Object.freeze({
  enabled: true,
  sourceLanguage: "en",
  targetLanguage: "zh",
  displayMode: "bilingual",
  translationFirst: false,
  originalColor: "#ffffff",
  translationColor: "#ffe66d",
  originalFontSize: 28,
  translationFontSize: 30,
  backgroundColor: "#000000",
  backgroundOpacity: 0.65,
  subtitlePositionX: 50,
  subtitlePositionY: 82,
  fontWeight: 600,
  lineSpacing: 6,
  maxWidth: 84,
  hideNativeCaptions: true,
  historyPanelEnabled: false,
  historyPanelPositionX: 83,
  historyPanelPositionY: 50,
  historyPanelWidth: 34,
  historyPanelHeight: 100,
  historyOriginalColor: "#f8fafc",
  historyTranslationColor: "#fde68a",
  historyOriginalFontSize: 15,
  historyTranslationFontSize: 16,
  historyBackgroundOpacity: 0.82,
  historyLineSpacing: 6,
});

const DISPLAY_MODES = new Set<DisplayMode>(["bilingual", "translated", "original"]);
const FONT_WEIGHTS = new Set<SubtitleFontWeight>([400, 500, 600, 700]);
const LANGUAGE_CODE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z]{2,8})*$/;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function numberValue(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function colorValue(value: unknown, fallback: string): string {
  return typeof value === "string" && COLOR_PATTERN.test(value) ? value.toLowerCase() : fallback;
}

function languageValue(value: unknown, fallback: string): string {
  return typeof value === "string" && LANGUAGE_CODE_PATTERN.test(value) ? value : fallback;
}

export function normalizeSettings(value: unknown): SubtitleSettings {
  const input = isRecord(value) ? value : {};
  const displayMode = DISPLAY_MODES.has(input.displayMode as DisplayMode)
    ? (input.displayMode as DisplayMode)
    : DEFAULT_SETTINGS.displayMode;
  const fontWeight = FONT_WEIGHTS.has(input.fontWeight as SubtitleFontWeight)
    ? (input.fontWeight as SubtitleFontWeight)
    : DEFAULT_SETTINGS.fontWeight;
  const legacyPositionY =
    typeof input.verticalPosition === "number" && Number.isFinite(input.verticalPosition)
      ? 100 - numberValue(input.verticalPosition, 12, 2, 40)
      : DEFAULT_SETTINGS.subtitlePositionY;

  return {
    enabled: booleanValue(input.enabled, DEFAULT_SETTINGS.enabled),
    sourceLanguage: languageValue(input.sourceLanguage, DEFAULT_SETTINGS.sourceLanguage),
    targetLanguage: languageValue(input.targetLanguage, DEFAULT_SETTINGS.targetLanguage),
    displayMode,
    translationFirst: booleanValue(input.translationFirst, DEFAULT_SETTINGS.translationFirst),
    originalColor: colorValue(input.originalColor, DEFAULT_SETTINGS.originalColor),
    translationColor: colorValue(input.translationColor, DEFAULT_SETTINGS.translationColor),
    originalFontSize: numberValue(input.originalFontSize, DEFAULT_SETTINGS.originalFontSize, 18, 48),
    translationFontSize: numberValue(input.translationFontSize, DEFAULT_SETTINGS.translationFontSize, 18, 48),
    backgroundColor: colorValue(input.backgroundColor, DEFAULT_SETTINGS.backgroundColor),
    backgroundOpacity: numberValue(input.backgroundOpacity, DEFAULT_SETTINGS.backgroundOpacity, 0, 0.95),
    subtitlePositionX: numberValue(input.subtitlePositionX, DEFAULT_SETTINGS.subtitlePositionX, 0, 100),
    subtitlePositionY: numberValue(input.subtitlePositionY, legacyPositionY, 0, 100),
    fontWeight,
    lineSpacing: numberValue(input.lineSpacing, DEFAULT_SETTINGS.lineSpacing, 0, 20),
    maxWidth: numberValue(input.maxWidth, DEFAULT_SETTINGS.maxWidth, 50, 98),
    hideNativeCaptions: booleanValue(input.hideNativeCaptions, DEFAULT_SETTINGS.hideNativeCaptions),
    historyPanelEnabled: booleanValue(input.historyPanelEnabled, DEFAULT_SETTINGS.historyPanelEnabled),
    historyPanelPositionX: numberValue(
      input.historyPanelPositionX,
      DEFAULT_SETTINGS.historyPanelPositionX,
      0,
      100,
    ),
    historyPanelPositionY: numberValue(
      input.historyPanelPositionY,
      DEFAULT_SETTINGS.historyPanelPositionY,
      0,
      100,
    ),
    historyPanelWidth: numberValue(input.historyPanelWidth, DEFAULT_SETTINGS.historyPanelWidth, 20, 80),
    historyPanelHeight: numberValue(input.historyPanelHeight, DEFAULT_SETTINGS.historyPanelHeight, 30, 100),
    historyOriginalColor: colorValue(input.historyOriginalColor, DEFAULT_SETTINGS.historyOriginalColor),
    historyTranslationColor: colorValue(
      input.historyTranslationColor,
      DEFAULT_SETTINGS.historyTranslationColor,
    ),
    historyOriginalFontSize: numberValue(
      input.historyOriginalFontSize,
      DEFAULT_SETTINGS.historyOriginalFontSize,
      12,
      32,
    ),
    historyTranslationFontSize: numberValue(
      input.historyTranslationFontSize,
      DEFAULT_SETTINGS.historyTranslationFontSize,
      12,
      32,
    ),
    historyBackgroundOpacity: numberValue(
      input.historyBackgroundOpacity,
      DEFAULT_SETTINGS.historyBackgroundOpacity,
      0,
      0.95,
    ),
    historyLineSpacing: numberValue(
      input.historyLineSpacing,
      DEFAULT_SETTINGS.historyLineSpacing,
      0,
      20,
    ),
  };
}
