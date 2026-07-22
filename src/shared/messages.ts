export type TranslatorState =
  | "idle"
  | "checking"
  | "unsupported"
  | "unavailable"
  | "downloadable"
  | "downloading"
  | "ready"
  | "error";

export interface ContentRuntimeStatus {
  supportedPage: boolean;
  enabled: boolean;
  captionDetected: boolean;
  translatorState: TranslatorState;
  translatorProgress: number | null;
  error: string | null;
  videoId: string | null;
}

export type ExtensionMessage =
  | { type: "bilingual-subtitles:get-status" }
  | { type: "bilingual-subtitles:show-setup" };

export interface StatusMessageResponse {
  ok: boolean;
  status?: ContentRuntimeStatus;
  error?: string;
}
