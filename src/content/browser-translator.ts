import type { TranslatorState } from "../shared/messages";

interface DownloadProgressEvent extends Event {
  loaded: number;
}

interface TranslatorMonitor {
  addEventListener(type: "downloadprogress", listener: (event: DownloadProgressEvent) => void): void;
}

interface TranslatorCreateOptions {
  sourceLanguage: string;
  targetLanguage: string;
  monitor?: (monitor: TranslatorMonitor) => void;
}

interface TranslatorSession {
  translate(text: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy(): void;
}

interface TranslatorFactory {
  availability(options: Pick<TranslatorCreateOptions, "sourceLanguage" | "targetLanguage">): Promise<string>;
  create(options: TranslatorCreateOptions): Promise<TranslatorSession>;
}

export interface TranslatorSnapshot {
  state: TranslatorState;
  progress: number | null;
  error: string | null;
}

type SnapshotListener = (snapshot: TranslatorSnapshot) => void;

function getTranslatorFactory(): TranslatorFactory | undefined {
  return (globalThis as typeof globalThis & { Translator?: TranslatorFactory }).Translator;
}

function errorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "浏览器要求由用户点击后再下载翻译模型。";
  }
  return error instanceof Error ? error.message : String(error);
}

export class BrowserTranslator {
  private sourceLanguage = "en";
  private targetLanguage = "zh";
  private session: TranslatorSession | undefined;
  private generation = 0;
  private snapshot: TranslatorSnapshot = { state: "idle", progress: null, error: null };

  constructor(private readonly onChange: SnapshotListener) {}

  get current(): TranslatorSnapshot {
    return { ...this.snapshot };
  }

  get ready(): boolean {
    return this.sourceLanguage === this.targetLanguage || this.snapshot.state === "ready";
  }

  configure(sourceLanguage: string, targetLanguage: string): void {
    if (sourceLanguage === this.sourceLanguage && targetLanguage === this.targetLanguage && this.snapshot.state !== "idle") {
      return;
    }

    this.generation += 1;
    this.destroySession();
    this.sourceLanguage = sourceLanguage;
    this.targetLanguage = targetLanguage;

    if (sourceLanguage === targetLanguage) {
      this.update({ state: "ready", progress: 1, error: null });
      return;
    }

    void this.checkAvailability(this.generation);
  }

  startFromUserGesture(): void {
    const factory = getTranslatorFactory();
    if (!factory) {
      this.update({ state: "unsupported", progress: null, error: "当前浏览器未提供本地 Translator API。" });
      return;
    }

    const generation = ++this.generation;
    this.destroySession();
    this.update({ state: "downloading", progress: 0, error: null });

    let creation: Promise<TranslatorSession>;
    try {
      creation = factory.create({
        sourceLanguage: this.sourceLanguage,
        targetLanguage: this.targetLanguage,
        monitor: (monitor) => {
          monitor.addEventListener("downloadprogress", (event) => {
            if (generation !== this.generation) return;
            const progress = Math.min(1, Math.max(0, event.loaded));
            this.update({ state: "downloading", progress, error: null });
          });
        },
      });
    } catch (error) {
      this.update({ state: "error", progress: null, error: errorMessage(error) });
      return;
    }

    void creation.then(
      (session) => {
        if (generation !== this.generation) {
          session.destroy();
          return;
        }
        this.session = session;
        this.update({ state: "ready", progress: 1, error: null });
      },
      (error) => {
        if (generation !== this.generation) return;
        this.update({ state: "error", progress: null, error: errorMessage(error) });
      },
    );
  }

  async translate(text: string, signal: AbortSignal): Promise<string> {
    if (this.sourceLanguage === this.targetLanguage) return text;
    if (!this.session) throw new Error("本地翻译模型尚未就绪。");
    return this.session.translate(text, { signal });
  }

  destroy(): void {
    this.generation += 1;
    this.destroySession();
    this.update({ state: "idle", progress: null, error: null });
  }

  private async checkAvailability(generation: number): Promise<void> {
    const factory = getTranslatorFactory();
    if (!factory) {
      this.update({ state: "unsupported", progress: null, error: "当前浏览器未提供本地 Translator API。" });
      return;
    }

    this.update({ state: "checking", progress: null, error: null });
    try {
      const availability = await factory.availability({
        sourceLanguage: this.sourceLanguage,
        targetLanguage: this.targetLanguage,
      });
      if (generation !== this.generation) return;

      if (availability === "available" || availability === "readily") {
        this.createReadySession(factory, generation);
      } else if (availability === "downloadable" || availability === "after-download") {
        this.update({ state: "downloadable", progress: 0, error: null });
      } else if (availability === "downloading") {
        this.update({ state: "downloadable", progress: null, error: null });
      } else {
        this.update({
          state: "unavailable",
          progress: null,
          error: `浏览器暂不支持 ${this.sourceLanguage} → ${this.targetLanguage} 的本地翻译。`,
        });
      }
    } catch (error) {
      if (generation !== this.generation) return;
      this.update({ state: "error", progress: null, error: errorMessage(error) });
    }
  }

  private createReadySession(factory: TranslatorFactory, generation: number): void {
    let creation: Promise<TranslatorSession>;
    try {
      creation = factory.create({
        sourceLanguage: this.sourceLanguage,
        targetLanguage: this.targetLanguage,
      });
    } catch (error) {
      this.update({ state: "error", progress: null, error: errorMessage(error) });
      return;
    }

    void creation.then(
      (session) => {
        if (generation !== this.generation) {
          session.destroy();
          return;
        }
        this.session = session;
        this.update({ state: "ready", progress: 1, error: null });
      },
      (error) => {
        if (generation !== this.generation) return;
        this.update({ state: "error", progress: null, error: errorMessage(error) });
      },
    );
  }

  private destroySession(): void {
    this.session?.destroy();
    this.session = undefined;
  }

  private update(snapshot: TranslatorSnapshot): void {
    this.snapshot = snapshot;
    this.onChange(this.current);
  }
}
