import { readYouTubeCaption } from "./caption-text";

interface YouTubeCaptionAdapterOptions {
  onPlayerChange: (player: HTMLElement | null) => void;
  onCue: (text: string) => void;
  onCaptionPresence: (detected: boolean) => void;
  onVideoChange: (videoId: string | null) => void;
}

function currentVideoId(): string | null {
  const url = new URL(location.href);
  if (url.pathname === "/watch") return url.searchParams.get("v");
  const shortsMatch = url.pathname.match(/^\/shorts\/([^/?]+)/);
  return shortsMatch?.[1] ?? null;
}

export class YouTubeCaptionAdapter {
  private lifecycleObserver: MutationObserver | undefined;
  private captionObserver: MutationObserver | undefined;
  private player: HTMLElement | null = null;
  private captionContainer: HTMLElement | null = null;
  private scanTimer: ReturnType<typeof setTimeout> | undefined;
  private cueTimer: ReturnType<typeof setTimeout> | undefined;
  private urlTimer: ReturnType<typeof setInterval> | undefined;
  private lastUrl = "";
  private lastVideoId: string | null = null;
  private lastCue = "";
  private captionDetected = false;

  constructor(private readonly options: YouTubeCaptionAdapterOptions) {}

  start(): void {
    this.lastUrl = location.href;
    this.lastVideoId = currentVideoId();
    this.options.onVideoChange(this.lastVideoId);

    document.addEventListener("yt-navigate-finish", this.handleNavigation);
    document.addEventListener("yt-page-data-updated", this.handleNavigation);

    this.lifecycleObserver = new MutationObserver(() => this.scheduleScan());
    this.lifecycleObserver.observe(document.documentElement, { childList: true, subtree: true });
    this.urlTimer = setInterval(() => {
      if (location.href !== this.lastUrl) this.handleNavigation();
    }, 1_000);

    this.scan();
  }

  stop(): void {
    document.removeEventListener("yt-navigate-finish", this.handleNavigation);
    document.removeEventListener("yt-page-data-updated", this.handleNavigation);
    this.lifecycleObserver?.disconnect();
    this.captionObserver?.disconnect();
    if (this.scanTimer !== undefined) clearTimeout(this.scanTimer);
    if (this.cueTimer !== undefined) clearTimeout(this.cueTimer);
    if (this.urlTimer !== undefined) clearInterval(this.urlTimer);
    this.scanTimer = undefined;
    this.cueTimer = undefined;
    this.urlTimer = undefined;
  }

  private readonly handleNavigation = (): void => {
    this.lastUrl = location.href;
    const videoId = currentVideoId();
    if (videoId !== this.lastVideoId) {
      this.lastVideoId = videoId;
      this.lastCue = "";
      this.options.onCue("");
      this.options.onVideoChange(videoId);
    }
    this.scheduleScan(0);
  };

  private scheduleScan(delay = 180): void {
    if (this.scanTimer !== undefined) clearTimeout(this.scanTimer);
    this.scanTimer = setTimeout(() => {
      this.scanTimer = undefined;
      this.scan();
    }, delay);
  }

  private scan(): void {
    const player = document.querySelector<HTMLElement>(".html5-video-player");
    if (player !== this.player) {
      this.player = player;
      this.options.onPlayerChange(player);
    }

    const captionContainer = player?.querySelector<HTMLElement>(".ytp-caption-window-container") ?? null;
    if (captionContainer !== this.captionContainer) {
      this.captionObserver?.disconnect();
      this.captionContainer = captionContainer;
      if (captionContainer) {
        this.captionObserver = new MutationObserver(() => this.scheduleCueRead());
        this.captionObserver.observe(captionContainer, {
          childList: true,
          characterData: true,
          subtree: true,
        });
      }
    }

    this.readCue();
  }

  private scheduleCueRead(): void {
    if (this.cueTimer !== undefined) clearTimeout(this.cueTimer);
    this.cueTimer = setTimeout(() => {
      this.cueTimer = undefined;
      this.readCue();
    }, 35);
  }

  private readCue(): void {
    const cue = this.captionContainer ? readYouTubeCaption(this.captionContainer) : "";
    const detected = Boolean(cue);
    if (detected !== this.captionDetected) {
      this.captionDetected = detected;
      this.options.onCaptionPresence(detected);
    }
    if (cue === this.lastCue) return;
    this.lastCue = cue;
    this.options.onCue(cue);
  }
}
