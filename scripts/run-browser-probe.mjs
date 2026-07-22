import { spawn } from "node:child_process";
import { readFile, readdir, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDirectory, "..");
const extensionDirectory = join(projectRoot, "probe-extension");
const fixturePath = join(projectRoot, "fixtures", "youtube-caption-fixture.html");

const browsers = {
  chrome: await resolveChromeExecutable(),
  edge: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
};

const runTranslation = process.argv.includes("--translate");
const requestedBrowser = process.argv.slice(2).find((argument) => !argument.startsWith("--")) ?? "all";
const browserNames = requestedBrowser === "all" ? Object.keys(browsers) : [requestedBrowser];

if (browserNames.some((name) => !browsers[name])) {
  console.error(`Unknown browser: ${requestedBrowser}`);
  process.exitCode = 2;
} else {
  const server = await startFixtureServer();
  const fixtureUrl = `http://127.0.0.1:${server.address().port}/youtube-caption-fixture.html`;
  const results = [];

  try {
    for (const browserName of browserNames) {
      results.push(await runProbe(browserName, browsers[browserName], fixtureUrl));
    }
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
  }

  console.log(JSON.stringify(results, null, 2));
  if (results.some((result) => !result.ok)) process.exitCode = 1;
}

async function startFixtureServer() {
  const fixture = await readFile(fixturePath);
  const server = createServer((request, response) => {
    if (request.url === "/youtube-caption-fixture.html" || request.url === "/") {
      response.writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8"
      });
      response.end(fixture);
      return;
    }

    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  return server;
}

async function runProbe(browserName, executablePath, fixtureUrl) {
  const startedAt = Date.now();
  const profileDirectory = await createTemporaryProfile(browserName);
  let browserProcess = null;
  let cdp = null;
  let currentStage = "starting browser";
  let readProcessOutput = () => "";

  try {
    await stat(executablePath);
    browserProcess = spawn(
      executablePath,
      [
        `--user-data-dir=${profileDirectory}`,
        `--disable-extensions-except=${extensionDirectory}`,
        `--load-extension=${extensionDirectory}`,
        "--remote-debugging-port=0",
        "--remote-allow-origins=*",
        "--headless=new",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-sync",
        "--mute-audio",
        "about:blank"
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true
      }
    );

    readProcessOutput = collectProcessOutput(browserProcess);
    const devTools = await waitForDevTools(profileDirectory, browserProcess, readProcessOutput);
    cdp = await createCdpClient(`ws://127.0.0.1:${devTools.port}${devTools.path}`);

    currentStage = "opening fixture";
    const version = await cdp.send("Browser.getVersion");
    const { targetId } = await cdp.send("Target.createTarget", { url: fixtureUrl });
    const { sessionId } = await cdp.send("Target.attachToTarget", {
      flatten: true,
      targetId
    });

    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Page.enable", {}, sessionId);
    await poll(async () => (await evaluate(cdp, sessionId, "document.readyState")) === "complete", 10000);
    currentStage = "waiting for extension content script";
    await poll(
      async () => Boolean(await evaluate(cdp, sessionId, "document.querySelector('#bilingual-subtitle-probe-root')")),
      10000
    );
    await poll(async () => {
      const state = await readOverlayState(cdp, sessionId);
      return state.sourceText === "Hello from the initial caption.";
    }, 5000);

    const initial = await readOverlayState(cdp, sessionId);

    await evaluate(
      cdp,
      sessionId,
      `(() => {
        const container = document.querySelector('.ytp-caption-window-container');
        container.innerHTML = '<span class="caption-visual-line"><span class="ytp-caption-segment">Learning never</span></span>';
        container.querySelector('.ytp-caption-segment').textContent = 'Learning never stops.';
        return true;
      })()`
    );
    await poll(
      async () => (await readOverlayState(cdp, sessionId)).sourceText === "Learning never stops.",
      5000
    );
    const updated = await readOverlayState(cdp, sessionId);

    const beforeDuplicateCount = updated.updateCount;
    await evaluate(
      cdp,
      sessionId,
      `document.querySelector('.ytp-caption-segment').textContent = 'Learning never stops.'`
    );
    await delay(180);
    const duplicate = await readOverlayState(cdp, sessionId);

    await evaluate(
      cdp,
      sessionId,
      `(() => {
        document.querySelector('#player')?.remove();
        const player = document.createElement('main');
        player.id = 'replacement-player';
        player.className = 'html5-video-player';
        player.setAttribute('data-probe-player', '');
        player.innerHTML = '<div class="ytp-caption-window-container"><span class="caption-visual-line"><span class="ytp-caption-segment">Caption after SPA navigation.</span></span></div>';
        document.body.append(player);
        history.pushState({}, '', '/watch?v=fixture-2');
        document.dispatchEvent(new CustomEvent('yt-navigate-finish'));
        return true;
      })()`
    );
    await poll(async () => {
      const state = await readOverlayState(cdp, sessionId);
      return state.parentId === "replacement-player" && state.sourceText === "Caption after SPA navigation.";
    }, 5000);
    const spa = await readOverlayState(cdp, sessionId);

    const checks = {
      contentScriptInjected: initial.status === "mounted",
      initialCaptionCaptured: initial.sourceText === "Hello from the initial caption.",
      shadowOverlayRendered: initial.shadowText.includes("译文探针"),
      incrementalCaptionDebounced: updated.sourceText === "Learning never stops.",
      duplicateCaptionSuppressed: duplicate.updateCount === beforeDuplicateCount,
      spaPlayerRemounted: spa.parentId === "replacement-player",
      spaCaptionCaptured: spa.sourceText === "Caption after SPA navigation."
    };

    currentStage = "probing Translator API";
    const translationSmoke = runTranslation
      ? await runTranslatorSmoke(cdp, sessionId)
      : null;
    const checksPassed = Object.values(checks).every(Boolean);

    return {
      browser: browserName,
      browserProduct: version.product,
      durationMs: Date.now() - startedAt,
      executablePath,
      ok: checksPassed && (!runTranslation || translationSmoke?.ok === true),
      checks,
      translator: {
        type: initial.translatorType,
        availability: initial.translatorAvailability
      },
      ...(translationSmoke ? { translationSmoke } : {})
    };
  } catch (error) {
    let targetSummary = [];
    if (cdp) {
      try {
        const targetResult = await cdp.send("Target.getTargets");
        targetSummary = targetResult.targetInfos
          .filter((target) => target.type !== "other")
          .slice(0, 20)
          .map((target) => ({ type: target.type, url: target.url }));
      } catch {
        // Preserve the original probe error.
      }
    }
    return {
      browser: browserName,
      durationMs: Date.now() - startedAt,
      ok: false,
      stage: currentStage,
      error: error instanceof Error ? error.message : String(error),
      processOutput: readProcessOutput(),
      targetSummary
    };
  } finally {
    cdp?.close();
    if (browserProcess && browserProcess.exitCode === null) browserProcess.kill();
    await delay(150);
    await removeTemporaryProfile(profileDirectory);
  }
}

async function runTranslatorSmoke(cdp, sessionId) {
  const api = await evaluate(
    cdp,
    sessionId,
    `(async () => {
      if (typeof Translator === 'undefined') {
        return { type: 'undefined', availability: 'unsupported' };
      }
      return {
        type: typeof Translator,
        availability: await Translator.availability({ sourceLanguage: 'en', targetLanguage: 'zh' })
      };
    })()`
  );
  if (api.type === "undefined" || api.availability === "unavailable") {
    return { ok: false, ...api };
  }

  const rect = await evaluate(
    cdp,
    sessionId,
    `(() => {
      const rect = document.querySelector('#translator-probe-button').getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`
  );
  await cdp.send("Input.dispatchMouseEvent", {
    button: "left",
    clickCount: 1,
    type: "mousePressed",
    x: rect.x,
    y: rect.y
  }, sessionId);
  await cdp.send("Input.dispatchMouseEvent", {
    button: "left",
    clickCount: 1,
    type: "mouseReleased",
    x: rect.x,
    y: rect.y
  }, sessionId);

  const deadline = Date.now() + 180000;
  let state = null;
  while (Date.now() < deadline) {
    state = await evaluate(cdp, sessionId, "globalThis.translationProbeState");
    if (["done", "error", "unsupported"].includes(state.status)) break;
    await delay(250);
  }

  if (!state || !["done", "error", "unsupported"].includes(state.status)) {
    return {
      ok: false,
      ...api,
      error: "Translation did not finish within 180 seconds.",
      progress: state?.progress ?? null,
      status: state?.status ?? "unknown"
    };
  }

  return {
    ok: state.status === "done" && typeof state.output === "string" && state.output.trim().length > 0 && state.output !== "Hello, world.",
    ...api,
    status: state.status,
    output: state.output,
    progress: state.progress,
    ...(state.error ? { error: state.error } : {})
  };
}

function collectProcessOutput(child) {
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    output += chunk.toString();
  });
  return () => output.slice(-4000);
}

async function createTemporaryProfile(browserName) {
  const { mkdtemp } = await import("node:fs/promises");
  return mkdtemp(join(tmpdir(), `bilingual-subtitle-${browserName}-`));
}

async function removeTemporaryProfile(profileDirectory) {
  const resolvedProfile = resolve(profileDirectory);
  const resolvedTemp = resolve(tmpdir());
  if (!resolvedProfile.startsWith(`${resolvedTemp}\\`)) {
    throw new Error(`Refusing to remove non-temporary profile: ${resolvedProfile}`);
  }
  await rm(resolvedProfile, { force: true, recursive: true, maxRetries: 3, retryDelay: 100 });
}

async function waitForDevTools(profileDirectory, child, readOutput) {
  const portFile = join(profileDirectory, "DevToolsActivePort");
  const deadline = Date.now() + 15000;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Browser exited before DevTools started. ${readOutput()}`.trim());
    }
    try {
      const [port, path] = (await readFile(portFile, "utf8")).trim().split(/\r?\n/);
      if (port && path) return { path, port };
    } catch {
      // The file is created asynchronously by Chromium.
    }
    await delay(100);
  }

  throw new Error(`Timed out waiting for DevTools. ${readOutput()}`.trim());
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
    close() {
      socket.close();
    },
    send(method, params = {}, sessionId) {
      const id = nextId++;
      return new Promise((resolveRequest, rejectRequest) => {
        pending.set(id, { reject: rejectRequest, resolve: resolveRequest });
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
    }
  };
}

async function evaluate(cdp, sessionId, expression, options = {}) {
  const response = await cdp.send(
    "Runtime.evaluate",
    {
      awaitPromise: true,
      expression,
      returnByValue: true,
      userGesture: options.userGesture === true
    },
    sessionId
  );

  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.text ?? "Runtime evaluation failed");
  }
  return response.result.value;
}

async function readOverlayState(cdp, sessionId) {
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const host = document.querySelector('#bilingual-subtitle-probe-root');
      if (!host) return { status: 'missing' };
      return {
        status: host.dataset.probeStatus,
        sourceText: host.dataset.sourceText ?? '',
        updateCount: Number(host.dataset.updateCount ?? 0),
        parentId: host.parentElement?.id ?? '',
        route: host.dataset.route ?? '',
        shadowText: host.shadowRoot?.textContent ?? '',
        translatorType: host.dataset.translatorType ?? '',
        translatorAvailability: host.dataset.translatorAvailability ?? ''
      };
    })()`
  );
}

async function poll(check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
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
        // Continue to another downloaded build.
      }
    }
  } catch {
    // Fall back to the locally installed branded Chrome below.
  }

  return "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
}
