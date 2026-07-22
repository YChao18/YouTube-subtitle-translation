import assert from "node:assert/strict";
import test from "node:test";

await import("../probe-extension/caption-core.js");

const { createCueTracker, normalizeCueText, normalizeSegments } = globalThis.BilingualProbeCore;

test("normalizes YouTube caption segments while preserving visual lines", () => {
  assert.equal(
    normalizeSegments(["  Hello   world ", "", " second\tline  "]),
    "Hello world\nsecond line"
  );
});

test("normalizes a complete cue without flattening visual lines", () => {
  assert.equal(normalizeCueText(" first   line \n second line "), "first line\nsecond line");
});

test("debounces incremental captions and emits only the latest cue", async () => {
  const emitted = [];
  const tracker = createCueTracker({
    delay: 15,
    onCue(text, count) {
      emitted.push({ text, count });
    }
  });

  tracker.push("Learning");
  tracker.push("Learning never");
  tracker.push("Learning never stops.");
  await new Promise((resolve) => setTimeout(resolve, 30));

  assert.deepEqual(emitted, [{ text: "Learning never stops.", count: 1 }]);
  tracker.dispose();
});

test("does not emit duplicate stabilized cues", async () => {
  const emitted = [];
  const tracker = createCueTracker({
    delay: 10,
    onCue(text) {
      emitted.push(text);
    }
  });

  tracker.push("Same cue");
  await new Promise((resolve) => setTimeout(resolve, 20));
  tracker.push("Same cue");
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(emitted, ["Same cue"]);
  tracker.dispose();
});
