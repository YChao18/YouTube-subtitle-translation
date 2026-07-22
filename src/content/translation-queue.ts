import { normalizeCaptionText } from "./caption-text";
import { LruCache } from "./lru-cache";

interface TranslationQueueOptions {
  translate: (text: string, signal: AbortSignal) => Promise<string>;
  onPending: (sourceText: string) => void;
  onResult: (sourceText: string, translatedText: string) => void;
  onError: (sourceText: string, error: Error) => void;
  debounceMs?: number;
  cacheSize?: number;
}

export class TranslationQueue {
  private readonly cache: LruCache<string, string>;
  private readonly debounceMs: number;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private controller: AbortController | undefined;
  private generation = 0;
  private lastSubmitted = "";

  constructor(private readonly options: TranslationQueueOptions) {
    this.debounceMs = options.debounceMs ?? 120;
    this.cache = new LruCache(options.cacheSize ?? 500);
  }

  submit(rawText: string): void {
    const sourceText = normalizeCaptionText(rawText);
    if (sourceText === this.lastSubmitted) return;

    this.lastSubmitted = sourceText;
    this.generation += 1;
    const generation = this.generation;
    this.cancelPendingWork();

    if (!sourceText) {
      this.options.onResult("", "");
      return;
    }

    this.options.onPending(sourceText);
    const cached = this.cache.get(sourceText);
    if (cached !== undefined) {
      queueMicrotask(() => {
        if (generation === this.generation) this.options.onResult(sourceText, cached);
      });
      return;
    }

    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.run(sourceText, generation);
    }, this.debounceMs);
  }

  reset(clearCache = false): void {
    this.generation += 1;
    this.lastSubmitted = "";
    this.cancelPendingWork();
    if (clearCache) this.cache.clear();
  }

  private cancelPendingWork(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.controller?.abort();
    this.controller = undefined;
  }

  private async run(sourceText: string, generation: number): Promise<void> {
    const controller = new AbortController();
    this.controller = controller;

    try {
      const translatedText = normalizeCaptionText(
        await this.options.translate(sourceText, controller.signal),
      );
      if (generation !== this.generation || controller.signal.aborted) return;
      this.cache.set(sourceText, translatedText);
      this.options.onResult(sourceText, translatedText);
    } catch (error) {
      if (controller.signal.aborted || generation !== this.generation) return;
      const normalizedError = error instanceof Error ? error : new Error(String(error));
      if (normalizedError.name !== "AbortError") this.options.onError(sourceText, normalizedError);
    } finally {
      if (this.controller === controller) this.controller = undefined;
    }
  }
}
