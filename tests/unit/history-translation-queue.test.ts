import { describe, expect, it, vi } from "vitest";
import { HistoryTranslationQueue } from "../../src/content/history-translation-queue";

describe("HistoryTranslationQueue", () => {
  it("translates every historical cue in playback order", async () => {
    const results: Array<[number, string]> = [];
    const translate = vi.fn(async (text: string) => `译:${text}`);
    const queue = new HistoryTranslationQueue({
      translate,
      onResult: (id, _source, translated) => results.push([id, translated]),
      onError: () => undefined,
    });

    queue.submit(1, "first");
    queue.submit(2, "second");

    await vi.waitFor(() => expect(results).toHaveLength(2));
    expect(results).toEqual([
      [1, "译:first"],
      [2, "译:second"],
    ]);
    expect(translate).toHaveBeenCalledTimes(2);
  });

  it("reuses cached translations for repeated text", async () => {
    const results: number[] = [];
    const translate = vi.fn(async (text: string) => `译:${text}`);
    const queue = new HistoryTranslationQueue({
      translate,
      onResult: (id) => results.push(id),
      onError: () => undefined,
    });

    queue.submit(1, "same cue");
    await vi.waitFor(() => expect(results).toEqual([1]));
    queue.submit(2, "same cue");
    await vi.waitFor(() => expect(results).toEqual([1, 2]));

    expect(translate).toHaveBeenCalledTimes(1);
  });

  it("drops an expired entry without blocking newer captions", async () => {
    const results: number[] = [];
    const translate = vi.fn(
      (text: string, signal: AbortSignal) =>
        new Promise<string>((resolve, reject) => {
          if (text === "new") {
            resolve("新");
            return;
          }
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    const queue = new HistoryTranslationQueue({
      translate,
      onResult: (id) => results.push(id),
      onError: () => undefined,
    });

    queue.submit(1, "expired");
    queue.submit(2, "new");
    await vi.waitFor(() => expect(translate).toHaveBeenCalledTimes(1));
    queue.discard(1);

    await vi.waitFor(() => expect(results).toEqual([2]));
  });

  it("replaces an in-flight translation when the same history entry is revised", async () => {
    const results: Array<[number, string, string]> = [];
    const translate = vi.fn(
      (text: string, signal: AbortSignal) =>
        new Promise<string>((resolve, reject) => {
          if (text === "new complete cue") {
            resolve("新译文");
            return;
          }
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    const queue = new HistoryTranslationQueue({
      translate,
      onResult: (id, source, translated) => results.push([id, source, translated]),
      onError: () => undefined,
    });

    queue.submit(1, "old partial cue");
    await vi.waitFor(() => expect(translate).toHaveBeenCalledTimes(1));
    queue.discard(1);
    queue.submit(1, "new complete cue");

    await vi.waitFor(() => expect(results).toEqual([[1, "new complete cue", "新译文"]]));
  });

  it("suppresses a cached callback after its history entry is discarded", async () => {
    const results: number[] = [];
    const queue = new HistoryTranslationQueue({
      translate: async (text) => `译:${text}`,
      onResult: (id) => results.push(id),
      onError: () => undefined,
    });

    queue.submit(1, "cached");
    await vi.waitFor(() => expect(results).toEqual([1]));
    queue.submit(2, "cached");
    queue.discard(2);
    await Promise.resolve();

    expect(results).toEqual([1]);
  });
});
