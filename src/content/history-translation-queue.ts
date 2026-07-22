import { normalizeCaptionText } from "./caption-text";
import { LruCache } from "./lru-cache";

interface HistoryTranslationQueueOptions {
  translate: (text: string, signal: AbortSignal) => Promise<string>;
  onResult: (id: number, sourceText: string, translatedText: string) => void;
  onError: (id: number, sourceText: string, error: Error) => void;
  cacheSize?: number;
}

interface HistoryTranslationTask {
  id: number;
  sourceText: string;
  generation: number;
}

export class HistoryTranslationQueue {
  private readonly cache: LruCache<string, string>;
  private readonly pending: HistoryTranslationTask[] = [];
  private readonly pendingKeys = new Set<string>();
  private controller: AbortController | undefined;
  private activeKey: string | undefined;
  private generation = 0;
  private running = false;

  constructor(private readonly options: HistoryTranslationQueueOptions) {
    this.cache = new LruCache(options.cacheSize ?? 500);
  }

  submit(id: number, rawSourceText: string): void {
    const sourceText = normalizeCaptionText(rawSourceText);
    const generation = this.generation;
    const key = this.taskKey(id, generation);
    if (!sourceText || this.pendingKeys.has(key)) return;

    const cached = this.cache.get(sourceText);
    if (cached !== undefined) {
      this.pendingKeys.add(key);
      queueMicrotask(() => {
        this.pendingKeys.delete(key);
        if (generation === this.generation) this.options.onResult(id, sourceText, cached);
      });
      return;
    }

    this.pending.push({ id, sourceText, generation });
    this.pendingKeys.add(key);
    void this.drain();
  }

  reset(clearCache = false): void {
    this.generation += 1;
    this.pending.length = 0;
    this.pendingKeys.clear();
    this.controller?.abort();
    this.controller = undefined;
    this.activeKey = undefined;
    if (clearCache) this.cache.clear();
  }

  discard(id: number): void {
    const key = this.taskKey(id, this.generation);
    for (let index = this.pending.length - 1; index >= 0; index -= 1) {
      const task = this.pending[index];
      if (this.taskKey(task.id, task.generation) === key) this.pending.splice(index, 1);
    }
    this.pendingKeys.delete(key);
    if (this.activeKey === key) this.controller?.abort();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      while (this.pending.length > 0) {
        const task = this.pending.shift()!;
        const key = this.taskKey(task.id, task.generation);
        if (task.generation !== this.generation) {
          this.pendingKeys.delete(key);
          continue;
        }

        const controller = new AbortController();
        this.controller = controller;
        this.activeKey = key;
        try {
          const translatedText = normalizeCaptionText(
            await this.options.translate(task.sourceText, controller.signal),
          );
          if (task.generation !== this.generation || controller.signal.aborted) continue;
          this.cache.set(task.sourceText, translatedText);
          this.options.onResult(task.id, task.sourceText, translatedText);
        } catch (error) {
          if (task.generation !== this.generation || controller.signal.aborted) continue;
          const normalizedError = error instanceof Error ? error : new Error(String(error));
          if (normalizedError.name !== "AbortError") {
            this.options.onError(task.id, task.sourceText, normalizedError);
          }
        } finally {
          if (this.controller === controller) this.controller = undefined;
          if (this.activeKey === key) this.activeKey = undefined;
          this.pendingKeys.delete(key);
        }
      }
    } finally {
      this.running = false;
      if (this.pending.length > 0) void this.drain();
    }
  }

  private taskKey(id: number, generation: number): string {
    return `${generation}:${id}`;
  }
}
