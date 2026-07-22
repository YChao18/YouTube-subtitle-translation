import { describe, expect, it } from "vitest";
import { constrainSubtitlePosition, resolveCueVisibility } from "../../src/content/subtitle-overlay";

describe("resolveCueVisibility", () => {
  it("shows only the current original while a bilingual translation is pending", () => {
    expect(resolveCueVisibility("bilingual", "Current cue", "")).toEqual({
      showBox: true,
      showOriginal: true,
      showTranslation: false,
    });
  });

  it("hides the empty overlay while a translated-only cue is pending", () => {
    expect(resolveCueVisibility("translated", "Current cue", "")).toEqual({
      showBox: false,
      showOriginal: false,
      showTranslation: false,
    });
  });

  it("shows both lines after a bilingual translation completes", () => {
    expect(resolveCueVisibility("bilingual", "Current cue", "当前字幕")).toEqual({
      showBox: true,
      showOriginal: true,
      showTranslation: true,
    });
  });
});

describe("constrainSubtitlePosition", () => {
  it("keeps every edge of the subtitle inside the player", () => {
    expect(
      constrainSubtitlePosition(
        { x: 95, y: 5 },
        { width: 1_000, height: 500 },
        { width: 400, height: 100 },
        10,
      ),
    ).toEqual({ x: 79, y: 12 });
  });

  it("centers an axis when the subtitle is larger than the player", () => {
    expect(
      constrainSubtitlePosition(
        { x: 10, y: 90 },
        { width: 300, height: 200 },
        { width: 400, height: 260 },
      ),
    ).toEqual({ x: 50, y: 50 });
  });
});
