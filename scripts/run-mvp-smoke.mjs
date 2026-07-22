import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDirectory, "..");
const browsers = {
  chrome: {
    executable: await resolveChromeExecutable(),
    extension: join(projectRoot, ".output", "chrome-mv3"),
  },
  edge: {
    executable: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    extension: join(projectRoot, ".output", "edge-mv3"),
  },
};
const requestedBrowser = process.argv.slice(2).find((value) => !value.startsWith("--")) ?? "all";
const liveMode = process.argv.includes("--live");
const browserNames = requestedBrowser === "all" ? Object.keys(browsers) : [requestedBrowser];

if (browserNames.some((name) => !(name in browsers))) {
  console.error(`Unknown browser: ${requestedBrowser}`);
  process.exitCode = 2;
} else {
  const results = [];
  for (const name of browserNames) results.push(await runSmoke(name, browsers[name]));
  console.log(JSON.stringify(results, null, 2));
  if (results.some((result) => !result.ok)) process.exitCode = 1;
}

async function runSmoke(browserName, browserDefinition) {
  const profileDirectory = await mkdtemp(join(tmpdir(), `bilingual-subtitle-mvp-${browserName}-`));
  let browserProcess;
  let cdp;
  let processOutput = () => "";
  let stage = "starting browser";
  const startedAt = Date.now();

  try {
    await stat(browserDefinition.executable);
    await stat(join(browserDefinition.extension, "manifest.json"));
    browserProcess = spawn(
      browserDefinition.executable,
      [
        `--user-data-dir=${profileDirectory}`,
        `--disable-extensions-except=${browserDefinition.extension}`,
        `--load-extension=${browserDefinition.extension}`,
        "--remote-debugging-port=0",
        "--remote-allow-origins=*",
        "--headless=new",
        "--no-sandbox",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-sync",
        "--mute-audio",
        "--autoplay-policy=no-user-gesture-required",
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    processOutput = collectProcessOutput(browserProcess);

    const devTools = await waitForDevTools(profileDirectory, browserProcess, processOutput);
    cdp = await createCdpClient(`ws://127.0.0.1:${devTools.port}${devTools.path}`);
    const version = await cdp.send("Browser.getVersion");

    stage = "opening YouTube origin";
    const youtubeUrl = liveMode
      ? "https://www.youtube.com/watch?v=o_XVt5rdpFY&hl=en"
      : "https://www.youtube.com/robots.txt";
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { flatten: true, targetId });
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Page.navigate", { url: youtubeUrl }, sessionId);
    if (liveMode) {
      await delay(2_000);
    } else {
      await poll(
        async () =>
          Boolean(
            await evaluate(
              cdp,
              sessionId,
              "location.hostname === 'www.youtube.com' && document.readyState !== 'loading'",
            ),
          ),
        30_000,
      );
    }

    if (liveMode) {
      stage = "waiting for a live YouTube caption";
      const live = await runLiveYouTubeCheck(cdp, sessionId);
      return {
        browser: browserName,
        browserProduct: version.product,
        durationMs: Date.now() - startedAt,
        ok: Object.values(live.checks).every(Boolean),
        checks: live.checks,
        sample: live.sample,
      };
    }

    stage = "creating YouTube caption fixture";
    await evaluate(
      cdp,
      sessionId,
      `(() => {
        document.body.innerHTML = '<main id="mvp-player" class="html5-video-player" style="position:relative;width:960px;height:540px;background:#111"><div class="ytp-caption-window-container"><div class="caption-window"><span class="caption-visual-line"><span class="ytp-caption-segment">Hello from the formal MVP.</span></span></div></div></main>';
        history.pushState({}, '', '/watch?v=mvp-smoke-1');
        document.dispatchEvent(new CustomEvent('yt-navigate-finish'));
        return location.href;
      })()`,
    );
    await poll(async () => (await readOverlay(cdp, sessionId)).original === "Hello from the formal MVP.", 15_000);
    const initial = await readOverlay(cdp, sessionId);

    stage = "checking incremental caption updates";
    await evaluate(
      cdp,
      sessionId,
      `(() => {
        const segment = document.querySelector('.ytp-caption-segment');
        segment.textContent = 'Learning never';
        segment.textContent = 'Learning never stops.';
      })()`,
    );
    await poll(async () => (await readOverlay(cdp, sessionId)).original === "Learning never stops.", 5_000);
    const updated = await readOverlay(cdp, sessionId);

    stage = "opening popup and changing settings";
    const extensionId = await findExtensionId(cdp);
    const { targetId: popupTargetId } = await cdp.send("Target.createTarget", {
      url: `chrome-extension://${extensionId}/popup.html`,
    });
    const { sessionId: popupSessionId } = await cdp.send("Target.attachToTarget", {
      flatten: true,
      targetId: popupTargetId,
    });
    await cdp.send("Runtime.enable", {}, popupSessionId);
    await cdp.send("Page.enable", {}, popupSessionId);
    await poll(
      async () =>
        Boolean(
          await evaluate(
            cdp,
            popupSessionId,
            "document.querySelector('#sourceLanguage')?.options.length >= 10 && document.querySelector('#enabled')?.checked",
          ),
        ),
      10_000,
    );
    const popup = await evaluate(
      cdp,
      popupSessionId,
      `({
        title: document.querySelector('h1')?.textContent,
        languageCount: document.querySelector('#sourceLanguage')?.options.length,
        enabled: document.querySelector('#enabled')?.checked,
        historyControlsRendered: Boolean(
          document.querySelector('#historyPanelEnabled') &&
          document.querySelector('#historyPanelWidth') &&
          document.querySelector('#historyPanelHeight')
        ),
        bottomControlRemoved: !document.querySelector('#verticalPosition'),
        dragHint: document.querySelector('.position-hint')?.textContent?.trim() ?? ''
      })`,
    );
    await evaluate(
      cdp,
      popupSessionId,
      `(() => {
        const color = document.querySelector('#translationColor');
        color.value = '#00ff00';
        color.dispatchEvent(new Event('input', { bubbles: true }));
        const size = document.querySelector('#translationFontSize');
        size.value = '36';
        size.dispatchEvent(new Event('input', { bubbles: true }));
      })()`,
    );
    try {
      await poll(async () => {
        const state = await readOverlay(cdp, sessionId);
        return state.translationColor === "#00ff00" && state.translationSize === "36px";
      }, 5_000);
    } catch (error) {
      const pageState = await readOverlay(cdp, sessionId);
      const popupState = await evaluate(
        cdp,
        popupSessionId,
        `(async () => ({
          colorInput: document.querySelector('#translationColor')?.value,
          sizeInput: document.querySelector('#translationFontSize')?.value,
          stored: (await chrome.storage.sync.get('settings')).settings
        }))()`,
      );
      throw new Error(`${error.message}; page=${JSON.stringify(pageState)}; popup=${JSON.stringify(popupState)}`);
    }
    const customized = await readOverlay(cdp, sessionId);

    stage = "opening and customizing history panel";
    await evaluate(
      cdp,
      popupSessionId,
      `(() => {
        const toggle = document.querySelector('#historyPanelEnabled');
        if (!toggle.checked) toggle.click();
        for (const [id, value] of [['historyPanelWidth', '42'], ['historyPanelHeight', '72']]) {
          const input = document.querySelector('#' + id);
          input.value = value;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      })()`,
    );
    await poll(async () => {
      const state = await readOverlay(cdp, sessionId);
      return (
        state.historyVisible &&
        state.historyEntryCount >= 2 &&
        Math.abs(state.historyWidth - 42) < 0.1 &&
        Math.abs(state.historyHeight - 72) < 0.1
      );
    }, 5_000);
    const historyPanel = await readOverlay(cdp, sessionId);

    stage = "dragging subtitle and saving position";
    await cdp.send("Page.bringToFront", {}, sessionId);
    await evaluate(cdp, sessionId, "scrollTo(0, document.documentElement.scrollHeight)");
    const dragStart = await evaluate(
      cdp,
      sessionId,
      `(() => {
        const host = document.querySelector('#bilingual-subtitles-extension-root');
        const rect = host?.shadowRoot?.querySelector('.subtitles')?.getBoundingClientRect();
        if (!rect) return null;
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`,
    );
    if (!dragStart) throw new Error("Could not locate the draggable subtitle box");
    await evaluate(
      cdp,
      sessionId,
      `(() => {
        const subtitle = document.querySelector('#bilingual-subtitles-extension-root')?.shadowRoot?.querySelector('.subtitles');
        globalThis.__bilingualDragEvents = [];
        for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) {
          subtitle?.addEventListener(type, (event) => globalThis.__bilingualDragEvents.push({
            type,
            x: event.clientX,
            y: event.clientY,
            pointerId: event.pointerId,
          }));
        }
      })()`,
    );
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: dragStart.x, y: dragStart.y }, sessionId);
    await cdp.send(
      "Input.dispatchMouseEvent",
      { type: "mousePressed", x: dragStart.x, y: dragStart.y, button: "left", buttons: 1, clickCount: 1 },
      sessionId,
    );
    await cdp.send(
      "Input.dispatchMouseEvent",
      { type: "mouseMoved", x: dragStart.x + 140, y: dragStart.y - 100, button: "left", buttons: 1 },
      sessionId,
    );
    await cdp.send(
      "Input.dispatchMouseEvent",
      { type: "mouseReleased", x: dragStart.x + 140, y: dragStart.y - 100, button: "left", buttons: 0, clickCount: 1 },
      sessionId,
    );
    try {
      await poll(async () => {
        const state = await readOverlay(cdp, sessionId);
        const stored = await evaluate(
          cdp,
          popupSessionId,
          `(async () => (await chrome.storage.sync.get('settings')).settings)()`,
        );
        return (
          Math.abs(state.positionX - 50) > 5 &&
          Math.abs(state.positionY - 82) > 5 &&
          Math.abs(stored.subtitlePositionX - state.positionX) < 0.1 &&
          Math.abs(stored.subtitlePositionY - state.positionY) < 0.1
        );
      }, 5_000);
    } catch (error) {
      const pageState = await readOverlay(cdp, sessionId);
      const stored = await evaluate(
        cdp,
        popupSessionId,
        `(async () => (await chrome.storage.sync.get('settings')).settings)()`,
      );
      const pointerEvents = await evaluate(cdp, sessionId, "globalThis.__bilingualDragEvents");
      const hitTest = await evaluate(
        cdp,
        sessionId,
        `(() => {
          const host = document.querySelector('#bilingual-subtitles-extension-root');
          const hit = document.elementFromPoint(${JSON.stringify(dragStart.x)}, ${JSON.stringify(dragStart.y)});
          const shadowHit = host?.shadowRoot?.elementFromPoint?.(${JSON.stringify(dragStart.x)}, ${JSON.stringify(dragStart.y)});
          return {
            viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
            hit: { id: hit?.id ?? '', className: String(hit?.className ?? ''), tagName: hit?.tagName ?? '' },
            shadowHit: { className: String(shadowHit?.className ?? ''), tagName: shadowHit?.tagName ?? '' },
            dragStart: ${JSON.stringify(dragStart)}
          };
        })()`,
      );
      throw new Error(
        `${error.message}; page=${JSON.stringify(pageState)}; stored=${JSON.stringify(stored)}; events=${JSON.stringify(pointerEvents)}; hit=${JSON.stringify(hitTest)}`,
      );
    }
    const dragged = await readOverlay(cdp, sessionId);
    const storedAfterDrag = await evaluate(
      cdp,
      popupSessionId,
      `(async () => (await chrome.storage.sync.get('settings')).settings)()`,
    );

    stage = "checking enable toggle";
    await evaluate(cdp, popupSessionId, "document.querySelector('#enabled').click()");
    await poll(async () => (await readOverlay(cdp, sessionId)).display === "none", 5_000);
    const disabled = await readOverlay(cdp, sessionId);
    await evaluate(cdp, popupSessionId, "document.querySelector('#enabled').click()");
    await poll(async () => (await readOverlay(cdp, sessionId)).display === "block", 5_000);

    stage = "checking SPA player remount";
    await evaluate(
      cdp,
      sessionId,
      `(() => {
        document.querySelector('#mvp-player')?.remove();
        const player = document.createElement('main');
        player.id = 'mvp-player-2';
        player.className = 'html5-video-player';
        player.style.cssText = 'position:relative;width:960px;height:540px;background:#111';
        player.innerHTML = '<div class="ytp-caption-window-container"><div class="caption-window"><span class="caption-visual-line"><span class="ytp-caption-segment">Caption after SPA navigation.</span></span></div></div>';
        document.body.append(player);
        history.pushState({}, '', '/watch?v=mvp-smoke-2');
        document.dispatchEvent(new CustomEvent('yt-navigate-finish'));
      })()`,
    );
    await poll(async () => {
      const state = await readOverlay(cdp, sessionId);
      return state.parentId === "mvp-player-2" && state.original === "Caption after SPA navigation.";
    }, 8_000);
    const spa = await readOverlay(cdp, sessionId);

    const checks = {
      contentScriptInjected: initial.present,
      shadowOverlayRendered: initial.original === "Hello from the formal MVP.",
      nativeCaptionsReplaced: initial.nativeHidden,
      translatorStateSurfaced: initial.setupText.length > 0 || initial.statusText.length > 0,
      incrementalCaptionCaptured: updated.original === "Learning never stops.",
      popupRendered: popup.title === "双语字幕助手" && popup.languageCount >= 10 && popup.enabled,
      historyControlsRendered: popup.historyControlsRendered,
      bottomPositionControlReplaced:
        popup.bottomControlRemoved && popup.dragHint.includes("拖") && popup.dragHint.includes("保存"),
      settingsPropagated: customized.translationColor === "#00ff00" && customized.translationSize === "36px",
      historyPanelRendered:
        historyPanel.historyVisible &&
        historyPanel.historyEntryCount >= 2 &&
        historyPanel.historyOriginalLineCount === historyPanel.historyEntryCount &&
        historyPanel.historyTranslationLineCount === historyPanel.historyEntryCount,
      historyPanelSizingPropagated:
        Math.abs(historyPanel.historyWidth - 42) < 0.1 && Math.abs(historyPanel.historyHeight - 72) < 0.1,
      subtitleDragPersisted:
        dragged.insidePlayer &&
        Math.abs(storedAfterDrag.subtitlePositionX - dragged.positionX) < 0.1 &&
        Math.abs(storedAfterDrag.subtitlePositionY - dragged.positionY) < 0.1,
      disableRestoresNativeLayer: disabled.display === "none" && !disabled.nativeHidden,
      spaPlayerRemounted: spa.parentId === "mvp-player-2",
      spaCaptionCaptured: spa.original === "Caption after SPA navigation.",
    };

    return {
      browser: browserName,
      browserProduct: version.product,
      durationMs: Date.now() - startedAt,
      ok: Object.values(checks).every(Boolean),
      checks,
    };
  } catch (error) {
    let targetSummary = [];
    if (cdp) {
      try {
        const targets = await cdp.send("Target.getTargets");
        targetSummary = targets.targetInfos
          .filter((item) => item.type !== "other")
          .map((item) => ({ type: item.type, url: item.url }))
          .slice(0, 20);
      } catch {
        // Preserve the original error.
      }
    }
    return {
      browser: browserName,
      durationMs: Date.now() - startedAt,
      ok: false,
      stage,
      error: error instanceof Error ? error.message : String(error),
      processOutput: processOutput(),
      targetSummary,
    };
  } finally {
    cdp?.close();
    if (browserProcess && browserProcess.exitCode === null) browserProcess.kill();
    await delay(150);
    await removeTemporaryProfile(profileDirectory);
  }
}

async function runLiveYouTubeCheck(cdp, sessionId) {
  await poll(
    async () =>
      Boolean(
        await evaluate(
          cdp,
          sessionId,
          "document.querySelector('.html5-video-player video') && document.querySelector('#bilingual-subtitles-extension-root')",
        ),
      ),
    20_000,
  );

  await evaluate(
    cdp,
    sessionId,
    `(() => {
      const activateCaptions = () => {
        document.querySelector('.ytp-ad-skip-button-modern, .ytp-skip-ad-button')?.click();
        const video = document.querySelector('.html5-video-player video');
        if (video) {
          video.muted = true;
          void video.play().catch(() => undefined);
        }
        const player = document.querySelector('#movie_player');
        player?.playVideo?.();
        try {
          const tracks = player?.getOption?.('captions', 'tracklist') ?? [];
          const english = tracks.find((track) => track.languageCode === 'en') ?? tracks[0];
          if (english) player?.setOption?.('captions', 'track', english);
          if (!player?.classList.contains('ad-showing') && video?.currentTime < 15) player?.seekTo?.(45, true);
        } catch {}
        const captionsButton = document.querySelector('.ytp-subtitles-button');
        if (captionsButton && captionsButton.getAttribute('aria-pressed') !== 'true') captionsButton.click();
      };
      activateCaptions();
      clearInterval(globalThis.__bilingualMvpLiveTimer);
      globalThis.__bilingualMvpLiveTimer = setInterval(activateCaptions, 1000);
    })()`,
  );

  try {
    await poll(
      async () => {
        const state = await readLiveYouTubeState(cdp, sessionId);
        return state.original.length > 0;
      },
      30_000,
    );
  } catch (error) {
    const state = await readLiveYouTubeState(cdp, sessionId);
    throw new Error(`${error.message}; liveState=${JSON.stringify(state)}`);
  }
  const state = await readLiveYouTubeState(cdp, sessionId);
  return {
    checks: {
      liveYouTubeLoaded: state.videoReadyState >= 2,
      extensionMountedInRealPlayer: state.parentHasPlayerClass,
      realCaptionSegmentDetected: state.nativeCaption.length > 0,
      liveCaptionRenderedInShadowDom: state.original.length > 0,
      nativeCaptionLayerReplaced: state.nativeHidden,
      modelSetupSurfaced: state.setupText.length > 0 || state.statusText.length > 0,
    },
    sample: {
      nativeCaption: state.nativeCaption,
      overlayCaption: state.original,
    },
  };
}

async function readLiveYouTubeState(cdp, sessionId) {
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const host = document.querySelector('#bilingual-subtitles-extension-root');
      const player = host?.parentElement;
      const shadow = host?.shadowRoot;
      const nativeCaption = Array.from(document.querySelectorAll('.ytp-caption-segment'))
        .map((item) => item.textContent ?? '')
        .join('')
        .replace(/\\s+/g, ' ')
        .trim();
      return {
        url: location.href,
        title: document.title,
        playerCount: document.querySelectorAll('.html5-video-player').length,
        hostPresent: Boolean(host),
        videoReadyState: document.querySelector('.html5-video-player video')?.readyState ?? 0,
        videoPaused: document.querySelector('.html5-video-player video')?.paused ?? null,
        videoCurrentTime: document.querySelector('.html5-video-player video')?.currentTime ?? null,
        videoError: document.querySelector('.html5-video-player video')?.error?.message ?? '',
        adShowing: document.querySelector('#movie_player')?.classList.contains('ad-showing') ?? false,
        trackCount: (() => { try { return document.querySelector('#movie_player')?.getOption?.('captions', 'tracklist')?.length ?? 0; } catch { return -1; } })(),
        captionsPressed: document.querySelector('.ytp-subtitles-button')?.getAttribute('aria-pressed') ?? '',
        parentHasPlayerClass: player?.classList.contains('html5-video-player') ?? false,
        nativeCaption,
        original: shadow?.querySelector('.original')?.textContent?.replace(/\\s+/g, ' ').trim() ?? '',
        nativeHidden: player?.classList.contains('bilingual-subtitles-active') ?? false,
        setupText: shadow?.querySelector('.setup-card:not([hidden])')?.textContent?.trim() ?? '',
        statusText: shadow?.querySelector('.status-pill:not([hidden])')?.textContent?.trim() ?? ''
      };
    })()`,
  );
}

async function readOverlay(cdp, sessionId) {
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const host = document.querySelector('#bilingual-subtitles-extension-root');
      const player = host?.parentElement;
      const shadow = host?.shadowRoot;
      const subtitle = shadow?.querySelector('.subtitles');
      const historyPanel = shadow?.querySelector('.history-panel');
      const playerRect = player?.getBoundingClientRect();
      const subtitleRect = subtitle?.getBoundingClientRect();
      return {
        present: Boolean(host && shadow),
        parentId: player?.id ?? '',
        original: shadow?.querySelector('.original')?.textContent ?? '',
        setupText: shadow?.querySelector('.setup-card:not([hidden])')?.textContent?.trim() ?? '',
        statusText: shadow?.querySelector('.status-pill:not([hidden])')?.textContent?.trim() ?? '',
        translationColor: host?.style.getPropertyValue('--bs-translation-color') ?? '',
        translationSize: host?.style.getPropertyValue('--bs-translation-size') ?? '',
        historyVisible: Boolean(historyPanel && !historyPanel.hidden),
        historyEntryCount: shadow?.querySelectorAll('.history-entry').length ?? 0,
        historyOriginalLineCount: shadow?.querySelectorAll('.history-entry .history-original').length ?? 0,
        historyTranslationLineCount: shadow?.querySelectorAll('.history-entry .history-translation').length ?? 0,
        historyWidth: Number.parseFloat(historyPanel?.style.width ?? ''),
        historyHeight: Number.parseFloat(historyPanel?.style.height ?? ''),
        positionX: Number.parseFloat(host?.style.getPropertyValue('--bs-position-x') ?? ''),
        positionY: Number.parseFloat(host?.style.getPropertyValue('--bs-position-y') ?? ''),
        insidePlayer: Boolean(
          playerRect &&
          subtitleRect &&
          subtitleRect.left >= playerRect.left - 0.5 &&
          subtitleRect.top >= playerRect.top - 0.5 &&
          subtitleRect.right <= playerRect.right + 0.5 &&
          subtitleRect.bottom <= playerRect.bottom + 0.5
        ),
        display: host?.style.display ?? '',
        nativeHidden: player?.classList.contains('bilingual-subtitles-active') ?? false
      };
    })()`,
  );
}

async function findExtensionId(cdp) {
  let extensionId;
  await poll(async () => {
    const targets = await cdp.send("Target.getTargets");
    const candidates = targets.targetInfos.filter(
      (item) => item.type === "service_worker" && item.url.startsWith("chrome-extension://"),
    );
    for (const candidate of candidates) {
      const { sessionId } = await cdp.send("Target.attachToTarget", {
        flatten: true,
        targetId: candidate.targetId,
      });
      try {
        await cdp.send("Runtime.enable", {}, sessionId);
        const name = await evaluate(cdp, sessionId, "chrome.runtime.getManifest().name");
        if (name === "双语字幕助手") {
          extensionId = candidate.url.match(/^chrome-extension:\/\/([^/]+)/)?.[1];
          return true;
        }
      } finally {
        await cdp.send("Target.detachFromTarget", { sessionId });
      }
    }
    return false;
  }, 10_000);
  return extensionId;
}

function collectProcessOutput(child) {
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk.toString()));
  child.stderr.on("data", (chunk) => (output += chunk.toString()));
  return () => output.slice(-4_000);
}

async function waitForDevTools(profileDirectory, child, readOutput) {
  const portFile = join(profileDirectory, "DevToolsActivePort");
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Browser exited before DevTools started. ${readOutput()}`);
    try {
      const [port, path] = (await readFile(portFile, "utf8")).trim().split(/\r?\n/);
      if (port && path) return { port, path };
    } catch {
      // Chromium writes this file asynchronously.
    }
    await delay(100);
  }
  throw new Error(`Timed out waiting for DevTools. ${readOutput()}`);
}

async function createCdpClient(url) {
  const socket = new WebSocket(url);
  let nextId = 1;
  const pending = new Map();
  await new Promise((resolveOpen, rejectOpen) => {
    socket.addEventListener("open", resolveOpen, { once: true });
    socket.addEventListener("error", rejectOpen, { once: true });
  });
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    if (!message.id || !pending.has(message.id)) return;
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  return {
    close: () => socket.close(),
    send(method, params = {}, sessionId) {
      const id = nextId++;
      return new Promise((resolveRequest, rejectRequest) => {
        pending.set(id, { resolve: resolveRequest, reject: rejectRequest });
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
    },
  };
}

async function evaluate(cdp, sessionId, expression) {
  const response = await cdp.send(
    "Runtime.evaluate",
    { awaitPromise: true, expression, returnByValue: true },
    sessionId,
  );
  if (response.exceptionDetails) {
    const detail =
      response.exceptionDetails.exception?.description ??
      response.exceptionDetails.exception?.value ??
      response.exceptionDetails.text ??
      "Runtime evaluation failed";
    throw new Error(detail);
  }
  return response.result.value;
}

async function poll(check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch (error) {
      lastError = error;
    }
    await delay(100);
  }
  throw lastError ?? new Error(`Condition was not met within ${timeoutMs}ms`);
}

async function removeTemporaryProfile(profileDirectory) {
  const resolvedProfile = resolve(profileDirectory);
  const resolvedTemp = resolve(tmpdir());
  if (!resolvedProfile.startsWith(`${resolvedTemp}\\`)) {
    throw new Error(`Refusing to remove non-temporary profile: ${resolvedProfile}`);
  }
  await rm(resolvedProfile, { force: true, recursive: true, maxRetries: 3, retryDelay: 100 });
}

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

async function resolveChromeExecutable() {
  if (process.env.BILINGUAL_CHROME_PATH) return process.env.BILINGUAL_CHROME_PATH;
  const cacheRoot = join(projectRoot, ".browser-cache", "chrome");
  try {
    const builds = (await readdir(cacheRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && entry.name.startsWith("win64-"))
      .map((entry) => entry.name)
      .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }));
    for (const build of builds) {
      const candidate = join(cacheRoot, build, "chrome-win64", "chrome.exe");
      try {
        await stat(candidate);
        return candidate;
      } catch {
        // Keep looking for another downloaded build.
      }
    }
  } catch {
    // Fall back to branded Chrome when no testing build exists.
  }
  return "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
}
