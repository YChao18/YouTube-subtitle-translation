import type { HistoryPanelLayout, SubtitleSettings } from "../shared/settings";
import type { SubtitleHistoryEntry } from "./subtitle-history";

const MIN_WIDTH = 20;
const MAX_WIDTH = 80;
const MIN_HEIGHT = 30;
const MAX_HEIGHT = 100;

export interface HistoryPanelGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function constrainHistoryPanelGeometry(geometry: HistoryPanelGeometry): HistoryPanelGeometry {
  const width = clamp(finiteOr(geometry.width, 34), MIN_WIDTH, MAX_WIDTH);
  const height = clamp(finiteOr(geometry.height, 100), MIN_HEIGHT, MAX_HEIGHT);
  const halfWidth = width / 2;
  const halfHeight = height / 2;

  return {
    x: clamp(finiteOr(geometry.x, 83), halfWidth, 100 - halfWidth),
    y: clamp(finiteOr(geometry.y, 50), halfHeight, 100 - halfHeight),
    width,
    height,
  };
}

function geometryFromSettings(settings: SubtitleSettings): HistoryPanelGeometry {
  return constrainHistoryPanelGeometry({
    x: settings.historyPanelPositionX,
    y: settings.historyPanelPositionY,
    width: settings.historyPanelWidth,
    height: settings.historyPanelHeight,
  });
}

function layoutPatch(geometry: HistoryPanelGeometry): HistoryPanelLayout {
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    historyPanelPositionX: round(geometry.x),
    historyPanelPositionY: round(geometry.y),
    historyPanelWidth: round(geometry.width),
    historyPanelHeight: round(geometry.height),
  };
}

type InteractionKind = "move" | "resize";

interface PanelInteraction {
  kind: InteractionKind;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startGeometry: HistoryPanelGeometry;
  geometry: HistoryPanelGeometry;
  moved: boolean;
}

export class SubtitleHistoryPanel {
  private readonly panel: HTMLElement;
  private readonly header: HTMLElement;
  private readonly list: HTMLElement;
  private readonly items: HTMLElement;
  private readonly emptyState: HTMLElement;
  private readonly count: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly resizeHandle: HTMLElement;
  private readonly entryElements = new Map<number, HTMLElement>();
  private settings: SubtitleSettings;
  private currentId: number | null = null;
  private interaction: PanelInteraction | null = null;

  constructor(
    private readonly host: HTMLElement,
    shadow: ShadowRoot,
    settings: SubtitleSettings,
    private readonly onSettingsChanged: (patch: Partial<SubtitleSettings>) => void,
  ) {
    this.settings = settings;
    const template = document.createElement("template");
    template.innerHTML = `
      <style>
        .history-panel {
          --bs-history-original-color: #f8fafc;
          --bs-history-translation-color: #fde68a;
          --bs-history-original-size: 15px;
          --bs-history-translation-size: 16px;
          --bs-history-line-spacing: 6px;
          position: absolute;
          z-index: 4;
          display: flex;
          min-width: 0;
          min-height: 0;
          flex-direction: column;
          overflow: hidden;
          border: 1px solid rgba(255, 255, 255, .2);
          border-radius: 10px;
          color: #f8fafc;
          background: rgba(7, 11, 18, .82);
          box-shadow: 0 14px 42px rgba(0, 0, 0, .42);
          backdrop-filter: blur(9px);
          pointer-events: auto;
        }
        .history-panel[hidden] { display: none !important; }
        .history-panel.interacting { user-select: none; }
        .history-panel-header {
          display: grid;
          min-height: 42px;
          flex: 0 0 auto;
          grid-template-columns: minmax(0, 1fr) auto 30px;
          gap: 8px;
          align-items: center;
          border-bottom: 1px solid rgba(255, 255, 255, .14);
          padding: 6px 7px 6px 12px;
          background: rgba(255, 255, 255, .07);
          cursor: move;
          touch-action: none;
        }
        .history-panel-title {
          overflow: hidden;
          font-size: 13px;
          font-weight: 700;
          letter-spacing: .04em;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .history-panel-count {
          color: rgba(226, 232, 240, .72);
          font-size: 11px;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }
        .history-panel-close {
          display: grid;
          width: 28px;
          height: 28px;
          place-items: center;
          border: 0;
          border-radius: 7px;
          padding: 0;
          color: #cbd5e1;
          background: transparent;
          font: inherit;
          font-size: 20px;
          line-height: 1;
          cursor: pointer;
        }
        .history-panel-close:hover,
        .history-panel-close:focus-visible {
          color: #fff;
          background: rgba(255, 255, 255, .13);
          outline: none;
        }
        .history-panel-list {
          min-height: 0;
          flex: 1 1 auto;
          overflow: auto;
          overscroll-behavior: contain;
          padding: 10px 11px 18px;
          scrollbar-color: rgba(255, 255, 255, .3) transparent;
          scrollbar-width: thin;
        }
        .history-panel-empty {
          display: grid;
          height: 100%;
          min-height: 96px;
          place-items: center;
          padding: 18px;
          color: rgba(226, 232, 240, .64);
          font-size: 12px;
          line-height: 1.6;
          text-align: center;
        }
        .history-panel-empty[hidden] { display: none !important; }
        .history-entry {
          position: relative;
          display: flex;
          flex-direction: column;
          gap: var(--bs-history-line-spacing);
          border-left: 2px solid transparent;
          padding: 9px 4px 11px 10px;
          overflow-wrap: anywhere;
        }
        .history-entry + .history-entry { border-top: 1px solid rgba(255, 255, 255, .09); }
        .history-entry.current {
          border-left-color: #67e8f9;
          background: linear-gradient(90deg, rgba(103, 232, 249, .1), transparent 78%);
        }
        .history-original,
        .history-translation {
          white-space: pre-line;
          line-height: calc(1.3em + var(--bs-history-line-spacing));
          user-select: text;
        }
        .history-original {
          color: var(--bs-history-original-color);
          font-size: var(--bs-history-original-size);
          font-weight: 500;
        }
        .history-translation {
          color: var(--bs-history-translation-color);
          font-size: var(--bs-history-translation-size);
          font-weight: 600;
        }
        .history-translation[data-state="pending"] {
          color: rgba(203, 213, 225, .64);
          font-size: max(12px, calc(var(--bs-history-translation-size) - 2px));
          font-style: italic;
          font-weight: 400;
        }
        .history-translation[data-state="error"] { color: #fca5a5; }
        .history-resize-handle {
          position: absolute;
          right: 0;
          bottom: 0;
          width: 22px;
          height: 22px;
          cursor: nwse-resize;
          touch-action: none;
        }
        .history-resize-handle::after {
          position: absolute;
          right: 5px;
          bottom: 5px;
          width: 8px;
          height: 8px;
          border-right: 2px solid rgba(255, 255, 255, .62);
          border-bottom: 2px solid rgba(255, 255, 255, .62);
          content: "";
        }
      </style>
      <section class="history-panel" hidden aria-label="历史字幕预览">
        <header class="history-panel-header" title="拖动面板可调整位置">
          <strong class="history-panel-title">历史字幕</strong>
          <span class="history-panel-count">0 条</span>
          <button class="history-panel-close" type="button" aria-label="关闭历史字幕面板">×</button>
        </header>
        <div class="history-panel-list" role="log" aria-live="off" tabindex="0">
          <div class="history-panel-empty">播放视频后，已经出现的原文与译文会保留在这里。</div>
          <div class="history-panel-items"></div>
        </div>
        <div class="history-resize-handle" role="separator" aria-label="拖动调整历史字幕面板大小"></div>
      </section>
    `;
    shadow.append(template.content);

    this.panel = shadow.querySelector<HTMLElement>(".history-panel")!;
    this.header = shadow.querySelector<HTMLElement>(".history-panel-header")!;
    this.list = shadow.querySelector<HTMLElement>(".history-panel-list")!;
    this.items = shadow.querySelector<HTMLElement>(".history-panel-items")!;
    this.emptyState = shadow.querySelector<HTMLElement>(".history-panel-empty")!;
    this.count = shadow.querySelector<HTMLElement>(".history-panel-count")!;
    this.closeButton = shadow.querySelector<HTMLButtonElement>(".history-panel-close")!;
    this.resizeHandle = shadow.querySelector<HTMLElement>(".history-resize-handle")!;

    for (const eventName of ["pointerdown", "click", "dblclick", "wheel"] as const) {
      this.panel.addEventListener(eventName, (event) => event.stopPropagation());
    }
    this.header.addEventListener("pointerdown", this.handlePointerDown);
    this.header.addEventListener("pointermove", this.handlePointerMove);
    this.header.addEventListener("pointerup", this.handlePointerUp);
    this.header.addEventListener("pointercancel", this.handlePointerCancel);
    this.header.addEventListener("lostpointercapture", this.handleLostPointerCapture);
    this.resizeHandle.addEventListener("pointerdown", this.handlePointerDown);
    this.resizeHandle.addEventListener("pointermove", this.handlePointerMove);
    this.resizeHandle.addEventListener("pointerup", this.handlePointerUp);
    this.resizeHandle.addEventListener("pointercancel", this.handlePointerCancel);
    this.resizeHandle.addEventListener("lostpointercapture", this.handleLostPointerCapture);
    this.closeButton.addEventListener("click", this.close);
    this.applySettings(settings);
  }

  applySettings(settings: SubtitleSettings): void {
    this.settings = settings;
    this.panel.style.setProperty("--bs-history-original-color", settings.historyOriginalColor);
    this.panel.style.setProperty("--bs-history-translation-color", settings.historyTranslationColor);
    this.panel.style.setProperty("--bs-history-original-size", `${settings.historyOriginalFontSize}px`);
    this.panel.style.setProperty("--bs-history-translation-size", `${settings.historyTranslationFontSize}px`);
    this.panel.style.setProperty("--bs-history-line-spacing", `${settings.historyLineSpacing}px`);
    this.panel.style.background = `rgba(7, 11, 18, ${settings.historyBackgroundOpacity})`;
    this.panel.hidden = !settings.historyPanelEnabled;
    if (!this.interaction) this.renderGeometry(geometryFromSettings(settings));
  }

  addEntry(entry: SubtitleHistoryEntry, removedIds: readonly number[] = []): void {
    const shouldFollow = this.isFollowingLatest();
    for (const id of removedIds) this.removeEntry(id);

    const element = document.createElement("article");
    element.className = "history-entry";
    element.dataset.historyId = String(entry.id);
    element.innerHTML = `
      <div class="history-original"></div>
      <div class="history-translation"></div>
    `;
    this.entryElements.set(entry.id, element);
    this.items.append(element);
    this.renderEntry(element, entry);
    this.setCurrent(entry.id);
    this.updateCount();
    if (shouldFollow) this.scrollToLatest();
  }

  updateEntry(entry: SubtitleHistoryEntry): void {
    const element = this.entryElements.get(entry.id);
    if (!element) return;
    const shouldFollow = this.isFollowingLatest();
    this.renderEntry(element, entry);
    if (shouldFollow && entry.id === this.currentId) this.scrollToLatest();
  }

  setCurrent(id: number | null): void {
    if (this.currentId !== null) this.entryElements.get(this.currentId)?.classList.remove("current");
    this.currentId = id;
    if (id !== null) this.entryElements.get(id)?.classList.add("current");
  }

  clear(): void {
    this.entryElements.clear();
    this.items.replaceChildren();
    this.currentId = null;
    this.list.scrollTop = 0;
    this.updateCount();
  }

  destroy(): void {
    this.finishInteraction(false);
    this.panel.remove();
  }

  private readonly close = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    this.settings = { ...this.settings, historyPanelEnabled: false };
    this.panel.hidden = true;
    this.onSettingsChanged({ historyPanelEnabled: false });
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !event.isPrimary || this.panel.hidden) return;
    if (event.currentTarget === this.header && (event.target as Element).closest("button")) return;
    const hostRect = this.host.getBoundingClientRect();
    if (hostRect.width <= 0 || hostRect.height <= 0) return;

    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const geometry = geometryFromSettings(this.settings);
    this.interaction = {
      kind: target === this.resizeHandle ? "resize" : "move",
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startGeometry: geometry,
      geometry,
      moved: false,
    };
    this.panel.classList.add("interacting");
    target.setPointerCapture(event.pointerId);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const interaction = this.interaction;
    if (!interaction || event.pointerId !== interaction.pointerId) return;
    event.preventDefault();
    event.stopPropagation();

    const hostRect = this.host.getBoundingClientRect();
    if (hostRect.width <= 0 || hostRect.height <= 0) return;
    const deltaX = ((event.clientX - interaction.startClientX) / hostRect.width) * 100;
    const deltaY = ((event.clientY - interaction.startClientY) / hostRect.height) * 100;
    if (Math.hypot(event.clientX - interaction.startClientX, event.clientY - interaction.startClientY) > 2) {
      interaction.moved = true;
    }

    interaction.geometry = constrainHistoryPanelGeometry(
      interaction.kind === "move"
        ? {
            ...interaction.startGeometry,
            x: interaction.startGeometry.x + deltaX,
            y: interaction.startGeometry.y + deltaY,
          }
        : {
            ...interaction.startGeometry,
            width: interaction.startGeometry.width + deltaX * 2,
            height: interaction.startGeometry.height + deltaY * 2,
          },
    );
    this.renderGeometry(interaction.geometry);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (!this.interaction || event.pointerId !== this.interaction.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    this.handlePointerMove(event);
    this.finishInteraction(true, event.currentTarget as HTMLElement);
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (!this.interaction || event.pointerId !== this.interaction.pointerId) return;
    this.finishInteraction(false, event.currentTarget as HTMLElement);
  };

  private readonly handleLostPointerCapture = (event: PointerEvent): void => {
    if (!this.interaction || event.pointerId !== this.interaction.pointerId) return;
    this.finishInteraction(true);
  };

  private finishInteraction(commit: boolean, captureTarget?: HTMLElement): void {
    const interaction = this.interaction;
    if (!interaction) return;
    this.interaction = null;
    this.panel.classList.remove("interacting");
    if (captureTarget?.hasPointerCapture(interaction.pointerId)) {
      captureTarget.releasePointerCapture(interaction.pointerId);
    }

    if (!commit || !interaction.moved) {
      this.renderGeometry(geometryFromSettings(this.settings));
      return;
    }

    const patch = layoutPatch(interaction.geometry);
    this.settings = { ...this.settings, ...patch };
    this.renderGeometry(interaction.geometry);
    this.onSettingsChanged(patch);
  }

  private renderGeometry(geometry: HistoryPanelGeometry): void {
    const constrained = constrainHistoryPanelGeometry(geometry);
    this.panel.style.left = `${constrained.x}%`;
    this.panel.style.top = `${constrained.y}%`;
    this.panel.style.width = `${constrained.width}%`;
    this.panel.style.height = `${constrained.height}%`;
    this.panel.style.transform = "translate(-50%, -50%)";
  }

  private renderEntry(element: HTMLElement, entry: SubtitleHistoryEntry): void {
    const original = element.querySelector<HTMLElement>(".history-original")!;
    const translation = element.querySelector<HTMLElement>(".history-translation")!;
    original.textContent = entry.sourceText;
    translation.dataset.state = entry.translationState;
    translation.title = entry.error ?? "";
    translation.textContent =
      entry.translationState === "ready"
          ? entry.translatedText || "（无译文）"
        : entry.translationState === "error"
          ? "翻译暂不可用"
          : "等待译文…";
  }

  private removeEntry(id: number): void {
    this.entryElements.get(id)?.remove();
    this.entryElements.delete(id);
    if (this.currentId === id) this.currentId = null;
  }

  private updateCount(): void {
    const size = this.entryElements.size;
    this.count.textContent = `${size} 条`;
    this.emptyState.hidden = size > 0;
  }

  private isFollowingLatest(): boolean {
    return this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 48;
  }

  private scrollToLatest(): void {
    requestAnimationFrame(() => {
      this.list.scrollTop = this.list.scrollHeight;
    });
  }
}
