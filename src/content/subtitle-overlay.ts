import type { TranslatorSnapshot } from "./browser-translator";
import type { DisplayMode, SubtitleSettings } from "../shared/settings";
import type { SubtitleHistoryEntry } from "./subtitle-history";
import { SubtitleHistoryPanel } from "./subtitle-history-panel";

const HOST_ID = "bilingual-subtitles-extension-root";
const PAGE_STYLE_ID = "bilingual-subtitles-extension-page-style";
const ACTIVE_CLASS = "bilingual-subtitles-active";

export interface CueVisibility {
  showBox: boolean;
  showOriginal: boolean;
  showTranslation: boolean;
}

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

export function constrainSubtitlePosition(
  position: Position,
  container: Size,
  subtitle: Size,
  padding = 8,
): Position {
  const constrainAxis = (percent: number, containerSize: number, subtitleSize: number): number => {
    const safePercent = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 50;
    if (!Number.isFinite(containerSize) || containerSize <= 0) return safePercent;

    const safeSubtitleSize = Number.isFinite(subtitleSize) ? Math.max(0, subtitleSize) : 0;
    const safePadding = Number.isFinite(padding) ? Math.max(0, padding) : 0;
    const minimumCenter = Math.min(containerSize / 2, safeSubtitleSize / 2 + safePadding);
    const maximumCenter = containerSize - minimumCenter;
    const center = (safePercent / 100) * containerSize;
    return (Math.min(maximumCenter, Math.max(minimumCenter, center)) / containerSize) * 100;
  };

  return {
    x: constrainAxis(position.x, container.width, subtitle.width),
    y: constrainAxis(position.y, container.height, subtitle.height),
  };
}

export function resolveCueVisibility(
  displayMode: DisplayMode,
  sourceText: string,
  translatedText: string,
): CueVisibility {
  const showOriginal = displayMode !== "translated" && sourceText.length > 0;
  const showTranslation = displayMode !== "original" && translatedText.length > 0;
  return {
    showBox: showOriginal || showTranslation,
    showOriginal,
    showTranslation,
  };
}

function rgba(hex: string, opacity: number): string {
  const value = hex.replace("#", "");
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

function installPageStyle(): void {
  if (document.getElementById(PAGE_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = PAGE_STYLE_ID;
  style.textContent = `
    .html5-video-player.${ACTIVE_CLASS} .ytp-caption-window-container {
      opacity: 0 !important;
      visibility: hidden !important;
    }
  `;
  (document.head ?? document.documentElement).append(style);
}

export class SubtitleOverlay {
  private readonly host: HTMLDivElement;
  private readonly subtitleBox: HTMLDivElement;
  private readonly originalLine: HTMLDivElement;
  private readonly translationLine: HTMLDivElement;
  private readonly statusPill: HTMLDivElement;
  private readonly setupCard: HTMLDivElement;
  private readonly setupTitle: HTMLDivElement;
  private readonly setupDescription: HTMLDivElement;
  private readonly progress: HTMLProgressElement;
  private readonly progressText: HTMLSpanElement;
  private readonly downloadButton: HTMLButtonElement;
  private readonly historyPanel: SubtitleHistoryPanel;
  private player: HTMLElement | null = null;
  private settings: SubtitleSettings;
  private translatorSnapshot: TranslatorSnapshot = { state: "idle", progress: null, error: null };
  private manuallyRevealed = false;
  private positionFrame: number | null = null;
  private readonly resizeObserver: ResizeObserver;
  private dragState: {
    pointerId: number;
    offsetX: number;
    offsetY: number;
    startClientX: number;
    startClientY: number;
    moved: boolean;
    position: Position;
  } | null = null;

  constructor(
    settings: SubtitleSettings,
    private readonly onDownloadRequested: () => void,
    private readonly onSettingsChanged: (patch: Partial<SubtitleSettings>) => void,
  ) {
    document.getElementById(HOST_ID)?.remove();
    installPageStyle();
    this.settings = settings;
    this.host = document.createElement("div");
    this.host.id = HOST_ID;
    this.host.setAttribute("data-bilingual-subtitles", "root");
    const shadow = this.host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        :host {
          --bs-original-color: #fff;
          --bs-translation-color: #ffe66d;
          --bs-original-size: 28px;
          --bs-translation-size: 30px;
          --bs-font-weight: 600;
          --bs-line-spacing: 6px;
          --bs-position-x: 50%;
          --bs-position-y: 82%;
          --bs-max-width: 84%;
          --bs-background: rgba(0, 0, 0, .65);
          position: absolute;
          inset: 0;
          z-index: 58;
          display: block;
          overflow: hidden;
          pointer-events: none;
          font-family: Roboto, "Noto Sans SC", "Microsoft YaHei", sans-serif;
        }
        *, *::before, *::after { box-sizing: border-box; }
        .subtitles {
          position: absolute;
          z-index: 3;
          left: var(--bs-position-x);
          top: var(--bs-position-y);
          width: max-content;
          max-width: var(--bs-max-width);
          transform: translate(-50%, -50%);
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--bs-line-spacing);
          padding: 8px 14px 9px;
          border-radius: 9px;
          background: var(--bs-background);
          text-align: center;
          line-height: 1.3;
          text-wrap: balance;
          text-shadow: 0 1px 3px rgba(0, 0, 0, .95);
          cursor: grab;
          pointer-events: auto;
          touch-action: none;
          user-select: none;
          transition: opacity 100ms ease;
        }
        .subtitles.dragging { cursor: grabbing; }
        .subtitles[hidden], .line[hidden], .status-pill[hidden], .setup-card[hidden], progress[hidden], button[hidden] {
          display: none !important;
        }
        .line {
          max-width: 100%;
          white-space: pre-line;
          overflow-wrap: anywhere;
          font-weight: var(--bs-font-weight);
        }
        .original {
          color: var(--bs-original-color);
          font-size: var(--bs-original-size);
          order: 1;
        }
        .translation {
          color: var(--bs-translation-color);
          font-size: var(--bs-translation-size);
          order: 2;
        }
        .translation-first .original { order: 2; }
        .translation-first .translation { order: 1; }
        .status-pill {
          position: absolute;
          z-index: 7;
          top: 16px;
          left: 50%;
          transform: translateX(-50%);
          padding: 7px 11px;
          border-radius: 999px;
          color: #fff;
          background: rgba(15, 23, 42, .86);
          box-shadow: 0 4px 14px rgba(0, 0, 0, .28);
          font-size: 13px;
          font-weight: 600;
        }
        .setup-card {
          position: absolute;
          z-index: 8;
          left: 50%;
          top: 50%;
          width: min(390px, calc(100% - 32px));
          transform: translate(-50%, -50%);
          padding: 18px;
          border: 1px solid rgba(255, 255, 255, .16);
          border-radius: 14px;
          color: #f8fafc;
          background: rgba(15, 23, 42, .94);
          box-shadow: 0 18px 50px rgba(0, 0, 0, .42);
          backdrop-filter: blur(12px);
          pointer-events: auto;
        }
        .setup-title { padding-right: 28px; font-size: 17px; font-weight: 700; }
        .setup-description { margin-top: 7px; color: #cbd5e1; font-size: 13px; line-height: 1.55; }
        .setup-actions { display: flex; align-items: center; gap: 10px; margin-top: 14px; }
        .download-button {
          border: 0;
          border-radius: 9px;
          padding: 9px 13px;
          color: #07111f;
          background: #67e8f9;
          font: inherit;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }
        .download-button:hover { background: #a5f3fc; }
        .download-button:disabled { cursor: wait; opacity: .68; }
        .close-button {
          position: absolute;
          top: 10px;
          right: 10px;
          width: 30px;
          height: 30px;
          border: 0;
          border-radius: 8px;
          color: #cbd5e1;
          background: transparent;
          font-size: 21px;
          line-height: 1;
          cursor: pointer;
        }
        .close-button:hover { color: #fff; background: rgba(255, 255, 255, .1); }
        progress { width: 108px; accent-color: #22d3ee; }
        .progress-text { min-width: 38px; color: #cbd5e1; font-size: 12px; }
      </style>
      <div class="status-pill" hidden role="status"></div>
      <section class="setup-card" hidden aria-live="polite">
        <button class="close-button" type="button" aria-label="关闭">×</button>
        <div class="setup-title"></div>
        <div class="setup-description"></div>
        <div class="setup-actions">
          <button class="download-button" type="button">下载并启用</button>
          <progress max="1" value="0" hidden></progress>
          <span class="progress-text"></span>
        </div>
      </section>
      <div class="subtitles" hidden aria-live="off" aria-label="字幕，可拖动调整位置" title="拖动字幕可调整位置">
        <div class="line original"></div>
        <div class="line translation"></div>
      </div>
    `;

    this.subtitleBox = shadow.querySelector<HTMLDivElement>(".subtitles")!;
    this.originalLine = shadow.querySelector<HTMLDivElement>(".original")!;
    this.translationLine = shadow.querySelector<HTMLDivElement>(".translation")!;
    this.statusPill = shadow.querySelector<HTMLDivElement>(".status-pill")!;
    this.setupCard = shadow.querySelector<HTMLDivElement>(".setup-card")!;
    this.setupTitle = shadow.querySelector<HTMLDivElement>(".setup-title")!;
    this.setupDescription = shadow.querySelector<HTMLDivElement>(".setup-description")!;
    this.progress = shadow.querySelector<HTMLProgressElement>("progress")!;
    this.progressText = shadow.querySelector<HTMLSpanElement>(".progress-text")!;
    this.downloadButton = shadow.querySelector<HTMLButtonElement>(".download-button")!;
    this.historyPanel = new SubtitleHistoryPanel(this.host, shadow, settings, this.onSettingsChanged);
    this.resizeObserver = new ResizeObserver(() => this.schedulePositionRender());
    this.subtitleBox.addEventListener("pointerdown", this.handlePointerDown);
    this.subtitleBox.addEventListener("pointermove", this.handlePointerMove);
    this.subtitleBox.addEventListener("pointerup", this.handlePointerUp);
    this.subtitleBox.addEventListener("pointercancel", this.handlePointerCancel);
    this.subtitleBox.addEventListener("lostpointercapture", this.handleLostPointerCapture);
    shadow.querySelector<HTMLButtonElement>(".close-button")!.addEventListener("click", () => {
      this.manuallyRevealed = false;
      this.setupCard.hidden = true;
    });
    this.downloadButton.addEventListener("click", () => this.onDownloadRequested());
    this.applySettings(settings);
  }

  mount(player: HTMLElement): void {
    if (this.player === player && this.host.isConnected) return;
    this.player?.classList.remove(ACTIVE_CLASS);
    this.player = player;
    player.append(this.host);
    this.resizeObserver.disconnect();
    this.resizeObserver.observe(player);
    this.resizeObserver.observe(this.subtitleBox);
    this.setActive(this.settings.enabled);
    this.schedulePositionRender();
  }

  unmount(): void {
    this.finishDrag(false);
    this.resizeObserver.disconnect();
    if (this.positionFrame !== null) {
      cancelAnimationFrame(this.positionFrame);
      this.positionFrame = null;
    }
    this.player?.classList.remove(ACTIVE_CLASS);
    this.player = null;
    this.host.remove();
  }

  destroy(): void {
    this.historyPanel.destroy();
    this.unmount();
  }

  setActive(enabled: boolean): void {
    this.host.style.display = enabled ? "block" : "none";
    this.player?.classList.toggle(ACTIVE_CLASS, enabled && this.settings.hideNativeCaptions);
  }

  applySettings(settings: SubtitleSettings): void {
    this.settings = settings;
    this.host.style.setProperty("--bs-original-color", settings.originalColor);
    this.host.style.setProperty("--bs-translation-color", settings.translationColor);
    this.host.style.setProperty("--bs-original-size", `${settings.originalFontSize}px`);
    this.host.style.setProperty("--bs-translation-size", `${settings.translationFontSize}px`);
    this.host.style.setProperty("--bs-font-weight", String(settings.fontWeight));
    this.host.style.setProperty("--bs-line-spacing", `${settings.lineSpacing}px`);
    this.host.style.setProperty("--bs-max-width", `${settings.maxWidth}%`);
    this.host.style.setProperty("--bs-background", rgba(settings.backgroundColor, settings.backgroundOpacity));
    this.subtitleBox.classList.toggle("translation-first", settings.translationFirst);
    this.historyPanel.applySettings(settings);
    if (!this.dragState) {
      this.setPositionStyles({ x: settings.subtitlePositionX, y: settings.subtitlePositionY });
      this.schedulePositionRender();
    }
    this.setActive(settings.enabled);
    this.applyDisplayMode();
  }

  setCue(sourceText: string, translatedText = ""): void {
    this.originalLine.textContent = sourceText;
    this.translationLine.textContent = translatedText;
    this.applyDisplayMode();
    this.schedulePositionRender();
  }

  addHistoryEntry(entry: SubtitleHistoryEntry, removedIds: readonly number[] = []): void {
    this.historyPanel.addEntry(entry, removedIds);
  }

  updateHistoryEntry(entry: SubtitleHistoryEntry): void {
    this.historyPanel.updateEntry(entry);
  }

  setCurrentHistoryEntry(id: number | null): void {
    this.historyPanel.setCurrent(id);
  }

  clearHistory(): void {
    this.historyPanel.clear();
  }

  setTranslatorStatus(snapshot: TranslatorSnapshot): void {
    const stateChanged = snapshot.state !== this.translatorSnapshot.state;
    this.translatorSnapshot = snapshot;
    if (stateChanged) this.manuallyRevealed = false;
    this.renderTranslatorStatus();
  }

  revealSetup(): void {
    this.manuallyRevealed = true;
    this.renderTranslatorStatus();
  }

  showTranslationError(message: string): void {
    this.statusPill.textContent = `翻译失败：${message}`;
    this.statusPill.hidden = false;
    setTimeout(() => {
      if (this.statusPill.textContent?.startsWith("翻译失败")) this.statusPill.hidden = true;
    }, 4_000);
  }

  private applyDisplayMode(): void {
    const visibility = resolveCueVisibility(
      this.settings.displayMode,
      this.originalLine.textContent ?? "",
      this.translationLine.textContent ?? "",
    );
    this.originalLine.hidden = !visibility.showOriginal;
    this.translationLine.hidden = !visibility.showTranslation;
    this.subtitleBox.hidden = !visibility.showBox;
    this.schedulePositionRender();
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !event.isPrimary || !this.player || this.subtitleBox.hidden) return;
    const hostRect = this.host.getBoundingClientRect();
    const subtitleRect = this.subtitleBox.getBoundingClientRect();
    if (hostRect.width <= 0 || hostRect.height <= 0 || subtitleRect.width <= 0 || subtitleRect.height <= 0) return;

    event.preventDefault();
    event.stopPropagation();
    const centerX = subtitleRect.left + subtitleRect.width / 2;
    const centerY = subtitleRect.top + subtitleRect.height / 2;
    this.dragState = {
      pointerId: event.pointerId,
      offsetX: event.clientX - centerX,
      offsetY: event.clientY - centerY,
      startClientX: event.clientX,
      startClientY: event.clientY,
      moved: false,
      position: {
        x: ((centerX - hostRect.left) / hostRect.width) * 100,
        y: ((centerY - hostRect.top) / hostRect.height) * 100,
      },
    };
    this.subtitleBox.classList.add("dragging");
    this.subtitleBox.setPointerCapture(event.pointerId);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    this.updateDragPosition(event);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    this.updateDragPosition(event);
    this.finishDrag(true);
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    this.finishDrag(false);
  };

  private readonly handleLostPointerCapture = (event: PointerEvent): void => {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    this.finishDrag(true);
  };

  private updateDragPosition(event: PointerEvent): void {
    const dragState = this.dragState;
    if (!dragState) return;
    const hostRect = this.host.getBoundingClientRect();
    const subtitleRect = this.subtitleBox.getBoundingClientRect();
    if (hostRect.width <= 0 || hostRect.height <= 0) return;

    if (Math.hypot(event.clientX - dragState.startClientX, event.clientY - dragState.startClientY) > 2) {
      dragState.moved = true;
    }
    dragState.position = constrainSubtitlePosition(
      {
        x: ((event.clientX - dragState.offsetX - hostRect.left) / hostRect.width) * 100,
        y: ((event.clientY - dragState.offsetY - hostRect.top) / hostRect.height) * 100,
      },
      { width: hostRect.width, height: hostRect.height },
      { width: subtitleRect.width, height: subtitleRect.height },
    );
    this.setPositionStyles(dragState.position);
  }

  private finishDrag(commit: boolean): void {
    const dragState = this.dragState;
    if (!dragState) return;
    this.dragState = null;
    this.subtitleBox.classList.remove("dragging");
    if (this.subtitleBox.hasPointerCapture(dragState.pointerId)) {
      this.subtitleBox.releasePointerCapture(dragState.pointerId);
    }

    if (!commit || !dragState.moved) {
      this.schedulePositionRender();
      return;
    }

    const position = {
      subtitlePositionX: Math.round(dragState.position.x * 100) / 100,
      subtitlePositionY: Math.round(dragState.position.y * 100) / 100,
    };
    this.settings = { ...this.settings, ...position };
    this.setPositionStyles({ x: position.subtitlePositionX, y: position.subtitlePositionY });
    this.onSettingsChanged(position);
  }

  private schedulePositionRender(): void {
    if (!this.player || this.dragState || this.positionFrame !== null) return;
    this.positionFrame = requestAnimationFrame(() => {
      this.positionFrame = null;
      if (!this.player || this.dragState) return;
      this.renderStoredPosition();
    });
  }

  private renderStoredPosition(): void {
    const position = {
      x: this.settings.subtitlePositionX,
      y: this.settings.subtitlePositionY,
    };
    if (this.subtitleBox.hidden) {
      this.setPositionStyles(position);
      return;
    }

    const hostRect = this.host.getBoundingClientRect();
    const subtitleRect = this.subtitleBox.getBoundingClientRect();
    this.setPositionStyles(
      constrainSubtitlePosition(
        position,
        { width: hostRect.width, height: hostRect.height },
        { width: subtitleRect.width, height: subtitleRect.height },
      ),
    );
  }

  private setPositionStyles(position: Position): void {
    this.host.style.setProperty("--bs-position-x", `${position.x}%`);
    this.host.style.setProperty("--bs-position-y", `${position.y}%`);
  }

  private renderTranslatorStatus(): void {
    const { state, progress, error } = this.translatorSnapshot;
    this.statusPill.hidden = true;
    this.progress.hidden = true;
    this.progressText.textContent = "";
    this.downloadButton.hidden = false;
    this.downloadButton.disabled = false;

    if (state === "checking") {
      this.statusPill.textContent = "正在检查本地翻译能力…";
      this.statusPill.hidden = false;
      this.setupCard.hidden = !this.manuallyRevealed;
      this.setupTitle.textContent = "正在检查浏览器";
      this.setupDescription.textContent = "正在确认所选语言是否可使用本地翻译。";
      this.downloadButton.hidden = true;
      return;
    }

    if (state === "downloadable") {
      this.setupTitle.textContent = "启用本地双语翻译";
      this.setupDescription.textContent = "首次使用需要下载所选语言模型。模型由浏览器管理，翻译过程在本机完成。";
      this.downloadButton.textContent = "下载并启用";
      this.setupCard.hidden = false;
      return;
    }

    if (state === "downloading") {
      const percent = progress === null ? null : Math.round(progress * 100);
      this.setupTitle.textContent = "正在下载语言模型";
      this.setupDescription.textContent = "请保持当前页面打开。下载完成后字幕会自动开始翻译。";
      this.downloadButton.textContent = "下载中";
      this.downloadButton.disabled = true;
      this.progress.hidden = progress === null;
      if (progress !== null) this.progress.value = progress;
      this.progressText.textContent = percent === null ? "准备中" : `${percent}%`;
      this.setupCard.hidden = false;
      return;
    }

    if (state === "unsupported" || state === "unavailable" || state === "error") {
      this.setupTitle.textContent = state === "unsupported" ? "浏览器暂不支持本地翻译" : "本地翻译暂不可用";
      this.setupDescription.textContent = error ?? "请更换语言组合或升级浏览器后重试。";
      this.downloadButton.hidden = true;
      this.setupCard.hidden = false;
      return;
    }

    if (state === "ready" && this.manuallyRevealed) {
      this.setupTitle.textContent = "本地翻译已就绪";
      this.setupDescription.textContent = "播放带字幕的视频后，双语字幕会自动显示。";
      this.downloadButton.hidden = true;
      this.setupCard.hidden = false;
      return;
    }

    this.setupCard.hidden = true;
  }
}
