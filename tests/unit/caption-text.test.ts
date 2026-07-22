import { describe, expect, it } from "vitest";
import {
  normalizeCaptionLine,
  normalizeCaptionText,
  readYouTubeCaption,
} from "../../src/content/caption-text";

interface FakeNode {
  textContent?: string;
  querySelectorAll(selector: string): FakeNode[];
}

function segment(text: string): FakeNode {
  return { textContent: text, querySelectorAll: () => [] };
}

function node(selectors: Record<string, FakeNode[]>): FakeNode {
  return { querySelectorAll: (selector) => selectors[selector] ?? [] };
}

describe("caption text", () => {
  it("normalizes invisible characters while preserving visual lines", () => {
    expect(normalizeCaptionLine("  Hello\u00a0  world\u200b ")).toBe("Hello world");
    expect(normalizeCaptionText(" first   line \n\n second\tline ")).toBe("first line\nsecond line");
  });

  it("reads the latest YouTube caption window and joins its visual lines", () => {
    const oldWindow = node({ ".ytp-caption-segment": [segment("Old caption")] });
    const lineOne = node({ ".ytp-caption-segment": [segment("Hello "), segment("world")] });
    const lineTwo = node({ ".ytp-caption-segment": [segment("Second  line")] });
    const latestWindow = node({
      ".ytp-caption-segment": [segment("Hello world"), segment("Second line")],
      ".caption-visual-line": [lineOne, lineTwo],
    });
    const container = node({ ".caption-window": [oldWindow, latestWindow] });

    expect(readYouTubeCaption(container as unknown as ParentNode)).toBe("Hello world\nSecond line");
  });
});
