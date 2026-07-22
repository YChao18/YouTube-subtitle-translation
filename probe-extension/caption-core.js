(function attachCaptionProbeCore(root) {
  "use strict";

  function normalizeSegment(value) {
    return String(value ?? "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeSegments(values) {
    return Array.from(values ?? [])
      .map(normalizeSegment)
      .filter(Boolean)
      .join("\n");
  }

  function normalizeCueText(value) {
    return String(value ?? "")
      .split(/\r?\n/)
      .map(normalizeSegment)
      .filter(Boolean)
      .join("\n");
  }

  function createCueTracker(options) {
    const {
      delay = 80,
      onCue,
      schedule = (callback, wait) => setTimeout(callback, wait),
      cancelSchedule = (handle) => clearTimeout(handle)
    } = options;

    let timer = null;
    let pendingText = "";
    let emittedText = null;
    let updateCount = 0;

    function flush() {
      timer = null;
      if (pendingText === emittedText) return;

      emittedText = pendingText;
      updateCount += 1;
      onCue(emittedText, updateCount);
    }

    function push(text) {
      pendingText = normalizeCueText(text);
      if (timer !== null) cancelSchedule(timer);
      timer = schedule(flush, delay);
    }

    function dispose() {
      if (timer !== null) cancelSchedule(timer);
      timer = null;
    }

    return {
      dispose,
      flush,
      get emittedText() {
        return emittedText;
      },
      get updateCount() {
        return updateCount;
      },
      push
    };
  }

  root.BilingualProbeCore = {
    createCueTracker,
    normalizeCueText,
    normalizeSegment,
    normalizeSegments
  };
})(globalThis);
