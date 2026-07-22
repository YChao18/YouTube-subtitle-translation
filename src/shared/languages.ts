export interface LanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: "en", label: "英语", nativeLabel: "English" },
  { code: "zh", label: "简体中文", nativeLabel: "简体中文" },
  { code: "zh-Hant", label: "繁体中文", nativeLabel: "繁體中文" },
  { code: "ja", label: "日语", nativeLabel: "日本語" },
  { code: "ko", label: "韩语", nativeLabel: "한국어" },
  { code: "es", label: "西班牙语", nativeLabel: "Español" },
  { code: "fr", label: "法语", nativeLabel: "Français" },
  { code: "de", label: "德语", nativeLabel: "Deutsch" },
  { code: "ru", label: "俄语", nativeLabel: "Русский" },
  { code: "pt", label: "葡萄牙语", nativeLabel: "Português" },
  { code: "it", label: "意大利语", nativeLabel: "Italiano" },
  { code: "ar", label: "阿拉伯语", nativeLabel: "العربية" },
  { code: "hi", label: "印地语", nativeLabel: "हिन्दी" },
] as const;

export function getLanguageLabel(code: string): string {
  const language = SUPPORTED_LANGUAGES.find((item) => item.code === code);
  return language ? `${language.label} · ${language.nativeLabel}` : code;
}
