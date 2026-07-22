import { browser } from "wxt/browser";
import { SUPPORTED_LANGUAGES } from "../../src/shared/languages";
import type { ContentRuntimeStatus, StatusMessageResponse } from "../../src/shared/messages";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  SETTINGS_KEY,
  type SubtitleFontWeight,
  type SubtitleSettings,
} from "../../src/shared/settings";
import { loadSettings } from "../../src/shared/storage";

const byId = <ElementType extends HTMLElement>(id: string): ElementType => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing popup element: ${id}`);
  return element as ElementType;
};

const enabledInput = byId<HTMLInputElement>("enabled");
const sourceSelect = byId<HTMLSelectElement>("sourceLanguage");
const targetSelect = byId<HTMLSelectElement>("targetLanguage");
const statusDot = byId<HTMLSpanElement>("status-dot");
const statusTitle = byId<HTMLElement>("status-title");
const statusDescription = byId<HTMLParagraphElement>("status-description");
let settings = normalizeSettings(DEFAULT_SETTINGS);

const COLOR_SETTING_IDS = [
  "originalColor",
  "translationColor",
  "backgroundColor",
  "historyOriginalColor",
  "historyTranslationColor",
] as const;

const RANGE_SETTING_IDS = [
  "originalFontSize",
  "translationFontSize",
  "backgroundOpacity",
  "maxWidth",
  "historyOriginalFontSize",
  "historyTranslationFontSize",
  "historyBackgroundOpacity",
  "historyLineSpacing",
  "historyPanelWidth",
  "historyPanelHeight",
] as const;

function populateLanguages(select: HTMLSelectElement): void {
  for (const language of SUPPORTED_LANGUAGES) {
    const option = document.createElement("option");
    option.value = language.code;
    option.textContent = `${language.label} · ${language.nativeLabel}`;
    select.append(option);
  }
}

function setStatus(kind: "neutral" | "ready" | "warning" | "error", title: string, description: string): void {
  statusDot.className = `status-dot ${kind === "neutral" ? "" : kind}`.trim();
  statusTitle.textContent = title;
  statusDescription.textContent = description;
}

function formatStatus(status: ContentRuntimeStatus): void {
  if (!status.supportedPage) {
    setStatus("neutral", "等待 YouTube 视频", "打开一个 YouTube 视频后即可显示双语字幕。");
    return;
  }
  if (!status.enabled) {
    setStatus("neutral", "双语字幕已暂停", "打开右上角开关或按 Alt + Shift + B 恢复。");
    return;
  }
  if (status.translatorState === "ready") {
    setStatus(
      "ready",
      status.captionDetected ? "翻译已就绪，已检测到字幕" : "翻译已就绪",
      status.captionDetected ? "字幕正在由本地模型处理。" : "请在 YouTube 播放器中开启原始字幕。",
    );
    return;
  }
  if (status.translatorState === "downloadable" || status.translatorState === "downloading") {
    const progress = status.translatorProgress === null ? "" : ` ${Math.round(status.translatorProgress * 100)}%`;
    setStatus("warning", "需要启用语言模型", `请在播放器内完成本地模型下载。${progress}`);
    return;
  }
  if (["unsupported", "unavailable", "error"].includes(status.translatorState)) {
    setStatus("error", "本地翻译不可用", status.error ?? "请升级浏览器或更换语言组合。");
    return;
  }
  setStatus("neutral", "正在检查本地翻译", "正在确认当前语言组合的可用性。");
}

function setRangeOutput(id: string, value: number): void {
  const output = byId<HTMLOutputElement>(`${id}-output`);
  if (id.includes("Opacity")) output.value = `${Math.round(value * 100)}%`;
  else if (id === "maxWidth" || id === "historyPanelWidth" || id === "historyPanelHeight") {
    output.value = `${value}%`;
  }
  else output.value = `${value}px`;

  const input = byId<HTMLInputElement>(id);
  const min = Number(input.min);
  const max = Number(input.max);
  const progress = max > min ? ((value - min) / (max - min)) * 100 : 0;
  input.style.setProperty("--range-progress", `${Math.min(100, Math.max(0, progress))}%`);
}

function render(next: SubtitleSettings): void {
  settings = next;
  enabledInput.checked = next.enabled;
  document.body.classList.toggle("disabled", !next.enabled);
  sourceSelect.value = next.sourceLanguage;
  targetSelect.value = next.targetLanguage;
  byId<HTMLSelectElement>("displayMode").value = next.displayMode;
  byId<HTMLInputElement>("translationFirst").checked = next.translationFirst;
  byId<HTMLInputElement>("hideNativeCaptions").checked = next.hideNativeCaptions;
  byId<HTMLInputElement>("historyPanelEnabled").checked = next.historyPanelEnabled;
  for (const id of COLOR_SETTING_IDS) byId<HTMLInputElement>(id).value = next[id];
  byId<HTMLSelectElement>("fontWeight").value = String(next.fontWeight);

  for (const id of RANGE_SETTING_IDS) {
    const input = byId<HTMLInputElement>(id);
    input.value = String(next[id]);
    setRangeOutput(id, next[id]);
  }
}

async function persist(patch: Partial<SubtitleSettings>): Promise<void> {
  settings = normalizeSettings({ ...settings, ...patch });
  render(settings);
  await browser.storage.sync.set({ [SETTINGS_KEY]: settings });
}

function bindControls(): void {
  enabledInput.addEventListener("change", () => void persist({ enabled: enabledInput.checked }));
  sourceSelect.addEventListener("change", () => void persist({ sourceLanguage: sourceSelect.value }));
  targetSelect.addEventListener("change", () => void persist({ targetLanguage: targetSelect.value }));
  byId<HTMLSelectElement>("displayMode").addEventListener("change", (event) => {
    void persist({ displayMode: (event.currentTarget as HTMLSelectElement).value as SubtitleSettings["displayMode"] });
  });
  byId<HTMLInputElement>("translationFirst").addEventListener("change", (event) => {
    void persist({ translationFirst: (event.currentTarget as HTMLInputElement).checked });
  });
  byId<HTMLInputElement>("hideNativeCaptions").addEventListener("change", (event) => {
    void persist({ hideNativeCaptions: (event.currentTarget as HTMLInputElement).checked });
  });
  byId<HTMLInputElement>("historyPanelEnabled").addEventListener("change", (event) => {
    void persist({ historyPanelEnabled: (event.currentTarget as HTMLInputElement).checked });
  });

  for (const id of COLOR_SETTING_IDS) {
    byId<HTMLInputElement>(id).addEventListener("input", (event) => {
      void persist({ [id]: (event.currentTarget as HTMLInputElement).value });
    });
  }

  for (const id of RANGE_SETTING_IDS) {
    byId<HTMLInputElement>(id).addEventListener("input", (event) => {
      const value = Number((event.currentTarget as HTMLInputElement).value);
      setRangeOutput(id, value);
      void persist({ [id]: value });
    });
  }

  byId<HTMLSelectElement>("fontWeight").addEventListener("change", (event) => {
    void persist({ fontWeight: Number((event.currentTarget as HTMLSelectElement).value) as SubtitleFontWeight });
  });

  byId<HTMLButtonElement>("reset").addEventListener("click", () => {
    void persist(normalizeSettings(DEFAULT_SETTINGS));
  });

  byId<HTMLButtonElement>("show-setup").addEventListener("click", () => void revealSetupInPlayer());
}

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

async function queryStatus(): Promise<void> {
  const tabId = await activeTabId();
  if (tabId === undefined) {
    setStatus("neutral", "没有活动页面", "请先打开一个 YouTube 视频。");
    return;
  }
  try {
    const response = (await browser.tabs.sendMessage(tabId, {
      type: "bilingual-subtitles:get-status",
    })) as StatusMessageResponse;
    if (response?.ok && response.status) formatStatus(response.status);
    else setStatus("error", "无法读取页面状态", response?.error ?? "请刷新视频页面后重试。");
  } catch {
    setStatus("neutral", "等待 YouTube 视频", "打开或刷新一个 YouTube 视频后即可使用。");
  }
}

async function revealSetupInPlayer(): Promise<void> {
  const tabId = await activeTabId();
  if (tabId === undefined) return;
  try {
    await browser.tabs.sendMessage(tabId, { type: "bilingual-subtitles:show-setup" });
    setStatus("warning", "请转到播放器", "在视频中央的卡片中点击“下载并启用”。");
  } catch {
    setStatus("error", "未连接 YouTube 页面", "请打开或刷新 YouTube 视频后重试。");
  }
}

async function main(): Promise<void> {
  populateLanguages(sourceSelect);
  populateLanguages(targetSelect);
  bindControls();
  render(await loadSettings());
  await queryStatus();
}

void main();
