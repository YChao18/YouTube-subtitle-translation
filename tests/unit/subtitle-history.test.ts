import { describe, expect, it } from "vitest";
import {
  isCaptionContinuation,
  SubtitleHistory,
} from "../../src/content/subtitle-history";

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

  it("revises an active entry and invalidates its stale translation", () => {
    const history = new SubtitleHistory();
    const entry = history.append("They definitely got AGI")!.entry;
    history.complete(entry.id, "他们肯定实现了 AGI");

    expect(history.updateSource(entry.id, "They definitely got AGI, maybe they")).toMatchObject({
      id: entry.id,
      sourceText: "They definitely got AGI, maybe they",
      translatedText: "",
      translationState: "pending",
      error: null,
    });
    expect(history.entries).toHaveLength(1);
  });
});

describe("isCaptionContinuation", () => {
  it("recognizes the incremental caption sequence that used to create duplicates", () => {
    const snapshots = [
      "everything. So, kind of they've definitely got AGI,",
      "everything. So, kind of they've definitely got AGI, maybe",
      "everything. So, kind of they've definitely got AGI, maybe they",
      "everything. So, kind of they've definitely got AGI, maybe they got like weak super intelligence.",
    ];

    for (let index = 1; index < snapshots.length; index += 1) {
      expect(isCaptionContinuation(snapshots[index - 1], snapshots[index])).toBe(true);
    }
  });

  it("recognizes line reflow without chaining a rolling caption window", () => {
    expect(isCaptionContinuation("They definitely got\nAGI", "They definitely got AGI, maybe")).toBe(
      true,
    );
    expect(
      isCaptionContinuation(
        "Everything suggests they got AGI, maybe they got",
        "AGI, maybe they got like weak super intelligence.",
      ),
    ).toBe(false);
  });

  it("starts a new entry when YouTube advances its overlapping caption window", () => {
    expect(
      isCaptionContinuation(
        "here we talk about all the scientific changes and all the social changes",
        "all the social changes that could happen over the next decade",
      ),
    ).toBe(false);
  });

  it("keeps unrelated captions as separate history entries", () => {
    expect(isCaptionContinuation("First topic is complete.", "Now for another subject.")).toBe(
      false,
    );
  });
});
