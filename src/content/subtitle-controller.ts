import { browser } from "wxt/browser";
import type { ContentRuntimeStatus, ExtensionMessage, StatusMessageResponse } from "../shared/messages";
import {
  normalizeSettings,
  SETTINGS_KEY,
  type SubtitleSettings,
} from "../shared/settings";
import { saveSettings } from "../shared/storage";
import { BrowserTranslator, type TranslatorSnapshot } from "./browser-translator";
import { HistoryTranslationQueue } from "./history-translation-queue";
import { SubtitleOverlay } from "./subtitle-overlay";
import { isCaptionContinuation, SubtitleHistory } from "./subtitle-history";
import { TranslationQueue } from "./translation-queue";
import { YouTubeCaptionAdapter } from "./youtube-caption-adapter";

function isSupportedVideoPage(): boolean {
  return location.pathname === "/watch" || location.pathname.startsWith("/shorts/");
}

export class SubtitleController {
  private settings: SubtitleSettings;
  private readonly overlay: SubtitleOverlay;
  private readonly translator: BrowserTranslator;
  private readonly translationQueue: TranslationQueue;
  private readonly historyTranslationQueue: HistoryTranslationQueue;
  private readonly history = new SubtitleHistory(200);
  private readonly adapter: YouTubeCaptionAdapter;
  private latestCue = "";
  private currentHistoryId: number | null = null;
  private status: ContentRuntimeStatus;

  constructor(settings: SubtitleSettings) {
    this.settings = settings;
    this.status = {
      supportedPage: isSupportedVideoPage(),
      enabled: settings.enabled,
      captionDetected: false,
      translatorState: "idle",
      translatorProgress: null,
      error: null,
      videoId: null,
    };

    this.translator = new BrowserTranslator((snapshot) => this.handleTranslatorChange(snapshot));
    this.overlay = new SubtitleOverlay(
      settings,
      () => this.translator.startFromUserGesture(),
      (patch) => this.persistOverlaySettings(patch),
    );
    this.translationQueue = new TranslationQueue({
      translate: (text, signal) => this.translator.translate(text, signal),
      onPending: (sourceText) => {
        if (sourceText === this.latestCue) this.overlay.setCue(sourceText);
      },
      onResult: (sourceText, translatedText) => {
        if (sourceText !== this.latestCue) return;
        this.overlay.setCue(sourceText, translatedText);
        this.completeCurrentHistoryTranslation(translatedText);
      },
      onError: (sourceText, error) => {
        if (sourceText !== this.latestCue) return;
        this.status.error = error.message;
        this.overlay.setCue(sourceText, "翻译失败");
        this.failHistoryTranslation(this.currentHistoryId, error.message);
        this.overlay.showTranslationError(error.message);
      },
    });
    this.historyTranslationQueue = new HistoryTranslationQueue({
      translate: (text, signal) => this.translator.translate(text, signal),
      onResult: (id, sourceText, translatedText) => {
        if (this.history.get(id)?.sourceText !== sourceText) return;
        this.completeHistoryTranslation(id, translatedText);
      },
      onError: (id, sourceText, error) => {
        if (this.history.get(id)?.sourceText !== sourceText) return;
        this.failHistoryTranslation(id, error.message);
      },
    });
    this.adapter = new YouTubeCaptionAdapter({
      onPlayerChange: (player) => {
        if (player) this.overlay.mount(player);
        else this.overlay.unmount();
      },
      onCue: (text) => this.handleCue(text),
      onCaptionPresence: (detected) => {
        this.status.captionDetected = detected;
      },
      onVideoChange: (videoId) => {
        this.status.videoId = videoId;
        this.status.supportedPage = isSupportedVideoPage();
        this.latestCue = "";
        this.currentHistoryId = null;
        this.translationQueue.reset();
        this.historyTranslationQueue.reset();
        this.history.clear();
        this.overlay.clearHistory();
        this.overlay.setCue("");
      },
    });
  }

  start(): void {
    browser.storage.onChanged.addListener(this.handleStorageChange);
    this.adapter.start();
    this.translator.configure(this.settings.sourceLanguage, this.settings.targetLanguage);
  }

  stop(): void {
    browser.storage.onChanged.removeListener(this.handleStorageChange);
    this.adapter.stop();
    this.translationQueue.reset();
    this.historyTranslationQueue.reset();
    this.translator.destroy();
    this.overlay.destroy();
  }

  getStatus(): ContentRuntimeStatus {
    return { ...this.status };
  }

  handleMessage(message: unknown): StatusMessageResponse | undefined {
    if (!message || typeof message !== "object" || !("type" in message)) return undefined;
    const typedMessage = message as ExtensionMessage;

    if (typedMessage.type === "bilingual-subtitles:get-status") {
      return { ok: true, status: this.getStatus() };
    }
    if (typedMessage.type === "bilingual-subtitles:show-setup") {
      this.overlay.revealSetup();
      return { ok: true, status: this.getStatus() };
    }
    return undefined;
  }

  private readonly handleStorageChange = (
    changes: Record<string, { newValue?: unknown }>,
    areaName: string,
  ): void => {
    if (areaName !== "sync" || !changes[SETTINGS_KEY]) return;
    this.applySettings(normalizeSettings(changes[SETTINGS_KEY].newValue));
  };

  private applySettings(next: SubtitleSettings): void {
    const languageChanged =
      next.sourceLanguage !== this.settings.sourceLanguage ||
      next.targetLanguage !== this.settings.targetLanguage;
    const enabledChanged = next.enabled !== this.settings.enabled;
    const displayModeChanged = next.displayMode !== this.settings.displayMode;
    this.settings = next;
    this.status.enabled = next.enabled;
    this.overlay.applySettings(next);

    if (languageChanged) {
      this.status.error = null;
      this.translationQueue.reset(true);
      this.historyTranslationQueue.reset(true);
      for (const entry of this.history.resetTranslations()) this.overlay.updateHistoryEntry(entry);
      this.translator.configure(next.sourceLanguage, next.targetLanguage);
    }

    if (!next.enabled) {
      this.translationQueue.reset();
      this.historyTranslationQueue.reset();
      return;
    }

    if (enabledChanged && this.latestCue && this.currentHistoryId === null) {
      this.appendHistoryEntry(this.latestCue);
    }
    if (enabledChanged || displayModeChanged || languageChanged) {
      this.renderLatestCue();
      this.queueUntranslatedHistory();
    }
  }

  private persistOverlaySettings(patch: Partial<SubtitleSettings>): void {
    this.settings = normalizeSettings({ ...this.settings, ...patch });
    void saveSettings(patch).catch((error: unknown) => {
      console.warn("Failed to save bilingual subtitle overlay settings", error);
    });
  }

  private handleCue(text: string): void {
    const previousHistoryId = this.currentHistoryId;
    this.latestCue = text;

    if (!this.settings.enabled) {
      this.currentHistoryId = null;
      this.overlay.setCurrentHistoryEntry(null);
      return;
    }

    const updatedCurrentEntry =
      text && previousHistoryId !== null
        ? this.updateCurrentHistoryEntry(previousHistoryId, text)
        : false;
    if (!updatedCurrentEntry) {
      this.currentHistoryId = null;
      if (text) this.appendHistoryEntry(text);
      else this.overlay.setCurrentHistoryEntry(null);
    }

    this.renderLatestCue();
    if (!updatedCurrentEntry && previousHistoryId !== null) {
      this.queueHistoryEntry(previousHistoryId);
    }
  }

  private renderLatestCue(): void {
    const sourceText = this.latestCue;
    if (!sourceText) {
      this.translationQueue.reset();
      this.overlay.setCue("");
      return;
    }

    if (this.settings.displayMode === "original") {
      this.translationQueue.reset();
      this.overlay.setCue(sourceText);
      this.queueHistoryEntry(this.currentHistoryId);
      return;
    }

    if (!this.translator.ready) {
      this.translationQueue.reset();
      this.overlay.setCue(sourceText);
      return;
    }

    if (this.settings.sourceLanguage === this.settings.targetLanguage) {
      this.translationQueue.reset();
      this.overlay.setCue(sourceText, sourceText);
      this.completeCurrentHistoryTranslation(sourceText);
      return;
    }

    this.translationQueue.submit(sourceText);
  }

  private handleTranslatorChange(snapshot: TranslatorSnapshot): void {
    this.status.translatorState = snapshot.state;
    this.status.translatorProgress = snapshot.progress;
    this.status.error = snapshot.error;
    this.overlay.setTranslatorStatus(snapshot);
    if (snapshot.state === "ready" && this.settings.enabled) {
      this.renderLatestCue();
      this.queueUntranslatedHistory();
    }
  }

  private appendHistoryEntry(sourceText: string): void {
    const result = this.history.append(sourceText);
    if (!result) return;
    for (const removedId of result.removedIds) this.historyTranslationQueue.discard(removedId);
    this.currentHistoryId = result.entry.id;
    this.overlay.addHistoryEntry(result.entry, result.removedIds);
  }

  private updateCurrentHistoryEntry(id: number, sourceText: string): boolean {
    const currentEntry = this.history.get(id);
    if (!currentEntry || !isCaptionContinuation(currentEntry.sourceText, sourceText)) return false;

    this.historyTranslationQueue.discard(id);
    const updatedEntry = this.history.updateSource(id, sourceText);
    if (!updatedEntry) return false;
    this.currentHistoryId = id;
    this.overlay.updateHistoryEntry(updatedEntry);
    this.overlay.setCurrentHistoryEntry(id);
    return true;
  }

  private completeCurrentHistoryTranslation(translatedText: string): void {
    this.completeHistoryTranslation(this.currentHistoryId, translatedText);
  }

  private completeHistoryTranslation(id: number | null, translatedText: string): void {
    if (id === null) return;
    const entry = this.history.complete(id, translatedText);
    if (entry) this.overlay.updateHistoryEntry(entry);
  }

  private failHistoryTranslation(id: number | null, error: string): void {
    if (id === null) return;
    const entry = this.history.fail(id, error);
    if (entry) this.overlay.updateHistoryEntry(entry);
  }

  private queueHistoryEntry(id: number | null): void {
    if (id === null || !this.translator.ready || !this.settings.enabled) return;
    const entry = this.history.get(id);
    if (!entry || entry.translationState !== "pending") return;
    if (this.settings.sourceLanguage === this.settings.targetLanguage) {
      this.completeHistoryTranslation(id, entry.sourceText);
      return;
    }
    this.historyTranslationQueue.submit(id, entry.sourceText);
  }

  private queueUntranslatedHistory(): void {
    if (!this.translator.ready || !this.settings.enabled) return;
    const currentUsesLiveQueue = this.settings.displayMode !== "original";
    for (const entry of this.history.entries) {
      if (entry.translationState !== "pending") continue;
      if (currentUsesLiveQueue && entry.id === this.currentHistoryId) continue;
      this.queueHistoryEntry(entry.id);
    }
  }
}
