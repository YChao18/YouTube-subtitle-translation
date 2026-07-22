import { describe, expect, it } from "vitest";
import { constrainHistoryPanelGeometry } from "../../src/content/subtitle-history-panel";

describe("constrainHistoryPanelGeometry", () => {
  it("keeps a full-height panel inside the player", () => {
    expect(
      constrainHistoryPanelGeometry({ x: 95, y: 5, width: 40, height: 100 }),
    ).toEqual({ x: 80, y: 50, width: 40, height: 100 });
  });

  it("clamps resizes to usable limits", () => {
    expect(
      constrainHistoryPanelGeometry({ x: -30, y: 130, width: 5, height: 10 }),
    ).toEqual({ x: 10, y: 85, width: 20, height: 30 });
  });
});
