import { describe, expect, it } from "vitest";
import { SubtitleHistory } from "../../src/content/subtitle-history";

describe("SubtitleHistory", () => {
  it("stores normalized original and translated text", () => {
    const history = new SubtitleHistory();
    const result = history.append("  Hello   world  ");

    expect(result?.entry).toMatchObject({
      id: 1,
      sourceText: "Hello world",
      translatedText: "",
      translationState: "pending",
    });

    expect(history.complete(1, "  你好   世界 ")).toMatchObject({
      translatedText: "你好 世界",
      translationState: "ready",
      error: null,
    });
  });

  it("caps memory usage and reports entries removed from the panel", () => {
    const history = new SubtitleHistory(2);
    history.append("one");
    history.append("two");
    const result = history.append("three");

    expect(result?.removedIds).toEqual([1]);
    expect(history.entries.map((entry) => entry.sourceText)).toEqual(["two", "three"]);
  });

  it("can invalidate translations after the language pair changes", () => {
    const history = new SubtitleHistory();
    const entry = history.append("caption")!.entry;
    history.fail(entry.id, "offline");

    expect(history.resetTranslations()).toEqual([
      expect.objectContaining({
        id: entry.id,
        translatedText: "",
        translationState: "pending",
        error: null,
      }),
    ]);
  });
});
