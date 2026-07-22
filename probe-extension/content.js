(function startBilingualSubtitleProbe() {
  "use strict";

  if (globalThis.__bilingualSubtitleProbeStarted) return;
  globalThis.__bilingualSubtitleProbeStarted = true;

  const core = globalThis.BilingualProbeCore;
  const ROOT_ID = "bilingual-subtitle-probe-root";
  const PLAYER_SELECTOR = ".html5-video-player, [data-probe-player]";
  const CAPTION_SELECTOR = ".ytp-caption-segment";

  let host = null;
  let sourceNode = null;
  let translationNode = null;
  let scanQueued = false;

  const cueTracker = core.createCueTracker({
    delay: 80,
    onCue(text, updateCount) {
      mountOverlay();
      if (!host || !sourceNode || !translationNode) return;

      host.dataset.sourceText = text;
      host.dataset.updateCount = String(updateCount);
      sourceNode.textContent = text;
      translationNode.textContent = text ? `译文探针：${text}` : "";
      host.hidden = !text;
    }
  });

  function createOverlay(player) {
    const nextHost = document.createElement("div");
    nextHost.id = ROOT_ID;
    nextHost.dataset.probeStatus = "mounted";
    nextHost.dataset.route = location.href;
    nextHost.dataset.translatorType = typeof Translator;
    nextHost.style.cssText = [
      "position:absolute",
      "inset:0",
      "z-index:2147483000",
      "pointer-events:none",
      "contain:layout style"
    ].join(";");

    const shadow = nextHost.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        :host { font-family: Arial, "Microsoft YaHei", sans-serif; }
        .subtitle {
          position: absolute;
          left: 8%;
          right: 8%;
          bottom: 11%;
          display: grid;
          gap: 4px;
          justify-items: center;
          color: white;
          text-align: center;
          text-shadow: 0 1px 3px #000, 0 0 2px #000;
        }
        .line {
          max-width: 100%;
          padding: 2px 8px;
          border-radius: 4px;
          background: rgba(0, 0, 0, 0.62);
          white-space: pre-line;
        }
        .original { font-size: clamp(16px, 2vw, 30px); }
        .translation { color: #ffe66d; font-size: clamp(17px, 2.1vw, 32px); }
      </style>
      <div class="subtitle" aria-live="polite">
        <div class="line original" data-role="original"></div>
        <div class="line translation" data-role="translation"></div>
      </div>
    `;

    player.append(nextHost);
    host = nextHost;
    sourceNode = shadow.querySelector('[data-role="original"]');
    translationNode = shadow.querySelector('[data-role="translation"]');
    probeTranslatorAvailability(nextHost);
  }

  function mountOverlay() {
    const player = document.querySelector(PLAYER_SELECTOR);
    if (!player) return;
    if (host?.isConnected && host.parentElement === player) return;

    host?.remove();
    createOverlay(player);
  }

  async function probeTranslatorAvailability(targetHost) {
    if (typeof Translator === "undefined") {
      targetHost.dataset.translatorAvailability = "unsupported";
      return;
    }

    targetHost.dataset.translatorAvailability = "checking";
    try {
      const availability = await Translator.availability({
        sourceLanguage: "en",
        targetLanguage: "zh"
      });
      if (targetHost.isConnected) {
        targetHost.dataset.translatorAvailability = String(availability);
      }
    } catch (error) {
      if (targetHost.isConnected) {
        targetHost.dataset.translatorAvailability = "error";
        targetHost.dataset.translatorError = String(error);
      }
    }
  }

  function readCaptionText() {
    return core.normalizeSegments(
      Array.from(document.querySelectorAll(CAPTION_SELECTOR), (element) => element.textContent)
    );
  }

  function scan() {
    scanQueued = false;
    mountOverlay();
    cueTracker.push(readCaptionText());
    if (host) host.dataset.route = location.href;
  }

  function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    Promise.resolve().then(scan);
  }

  const observer = new MutationObserver(queueScan);
  observer.observe(document.documentElement, {
    childList: true,
    characterData: true,
    subtree: true
  });

  document.addEventListener("yt-navigate-finish", queueScan);
  addEventListener("popstate", queueScan);
  addEventListener("hashchange", queueScan);
  queueScan();
})();
