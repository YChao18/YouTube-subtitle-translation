import { afterEach, describe, expect, it, vi } from "vitest";
import { TranslationQueue } from "../../src/content/translation-queue";

afterEach(() => {
  vi.useRealTimers();
});

describe("TranslationQueue", () => {
  it("debounces a cue and reuses the cached translation", async () => {
    vi.useFakeTimers();
    const translate = vi.fn(async (text: string) => `译:${text}`);
    const results: Array<[string, string]> = [];
    const queue = new TranslationQueue({
      translate,
      onPending: () => undefined,
      onResult: (source, translated) => results.push([source, translated]),
      onError: () => undefined,
      debounceMs: 20,
    });

    queue.submit(" Hello   world ");
    await vi.advanceTimersByTimeAsync(20);
    expect(results).toEqual([["Hello world", "译:Hello world"]]);
    expect(translate).toHaveBeenCalledTimes(1);

    queue.reset();
    queue.submit("Hello world");
    await vi.runAllTicks();
    expect(results).toHaveLength(2);
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it("aborts an obsolete translation and publishes only the latest cue", async () => {
    vi.useFakeTimers();
    const results: string[] = [];
    const translate = vi.fn(
      (text: string, signal: AbortSignal) =>
        new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => resolve(`译:${text}`), text === "first" ? 100 : 5);
          signal.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    const queue = new TranslationQueue({
      translate,
      onPending: () => undefined,
      onResult: (_source, translated) => results.push(translated),
      onError: () => undefined,
      debounceMs: 10,
    });

    queue.submit("first");
    await vi.advanceTimersByTimeAsync(10);
    queue.submit("second");
    await vi.advanceTimersByTimeAsync(15);

    expect(results).toEqual(["译:second"]);
    expect(translate).toHaveBeenCalledTimes(2);
  });
});
