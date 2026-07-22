import { normalizeCaptionText } from "./caption-text";

export type SubtitleHistoryTranslationState = "pending" | "ready" | "error";

export interface SubtitleHistoryEntry {
  id: number;
  sourceText: string;
  translatedText: string;
  translationState: SubtitleHistoryTranslationState;
  error: string | null;
}

export interface SubtitleHistoryAppendResult {
  entry: SubtitleHistoryEntry;
  removedIds: number[];
}

function copyEntry(entry: SubtitleHistoryEntry): SubtitleHistoryEntry {
  return { ...entry };
}

export class SubtitleHistory {
  private readonly items: SubtitleHistoryEntry[] = [];
  private nextId = 1;

  constructor(private readonly maxEntries = 200) {}

  get entries(): readonly SubtitleHistoryEntry[] {
    return this.items.map(copyEntry);
  }

  append(rawSourceText: string): SubtitleHistoryAppendResult | null {
    const sourceText = normalizeCaptionText(rawSourceText);
    if (!sourceText) return null;

    const entry: SubtitleHistoryEntry = {
      id: this.nextId++,
      sourceText,
      translatedText: "",
      translationState: "pending",
      error: null,
    };
    this.items.push(entry);

    const overflow = Math.max(0, this.items.length - Math.max(1, this.maxEntries));
    const removedIds = overflow > 0 ? this.items.splice(0, overflow).map((item) => item.id) : [];
    return { entry: copyEntry(entry), removedIds };
  }

  get(id: number): SubtitleHistoryEntry | undefined {
    const entry = this.items.find((item) => item.id === id);
    return entry ? copyEntry(entry) : undefined;
  }

  complete(id: number, rawTranslatedText: string): SubtitleHistoryEntry | undefined {
    const entry = this.items.find((item) => item.id === id);
    if (!entry) return undefined;
    entry.translatedText = normalizeCaptionText(rawTranslatedText);
    entry.translationState = "ready";
    entry.error = null;
    return copyEntry(entry);
  }

  fail(id: number, error: string): SubtitleHistoryEntry | undefined {
    const entry = this.items.find((item) => item.id === id);
    if (!entry) return undefined;
    entry.translatedText = "";
    entry.translationState = "error";
    entry.error = error;
    return copyEntry(entry);
  }

  resetTranslations(): readonly SubtitleHistoryEntry[] {
    for (const entry of this.items) {
      entry.translatedText = "";
      entry.translationState = "pending";
      entry.error = null;
    }
    return this.entries;
  }

  clear(): void {
    this.items.length = 0;
    this.nextId = 1;
  }
}
