export function normalizeCaptionLine(value: string): string {
  return value
    .replace(/[\u200b\u200e\u200f\ufeff]/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/[\t\r\f\v ]+/g, " ")
    .trim();
}

export function normalizeCaptionText(value: string): string {
  return value
    .split("\n")
    .map(normalizeCaptionLine)
    .filter(Boolean)
    .join("\n");
}

function textFromSegments(root: ParentNode): string {
  const segments = Array.from(root.querySelectorAll<HTMLElement>(".ytp-caption-segment"));
  return normalizeCaptionLine(segments.map((segment) => segment.textContent ?? "").join(""));
}

export function readYouTubeCaption(container: ParentNode): string {
  const windows = Array.from(container.querySelectorAll<HTMLElement>(".caption-window"));
  const activeWindow = [...windows].reverse().find((item) => textFromSegments(item));
  const root = activeWindow ?? container;
  const visualLines = Array.from(root.querySelectorAll<HTMLElement>(".caption-visual-line"));

  if (visualLines.length > 0) {
    const lines = visualLines.map(textFromSegments).filter(Boolean);
    if (lines.length > 0) return normalizeCaptionText(lines.join("\n"));
  }

  return textFromSegments(root);
}
