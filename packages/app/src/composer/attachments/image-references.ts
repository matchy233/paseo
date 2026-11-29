import type { ComposerAttachment } from "@/attachments/types";
import type { ComposerInputSnapshot } from "@/composer/input/input";

const REFERENCE = /\[Image #(\d+)\]/g;

/** The text that stands for the n-th attached image (1-based, in attachment order). */
export function imageReference(number: number): string {
  return `[Image #${number}]`;
}

export function countImageAttachments(attachments: readonly ComposerAttachment[]): number {
  return attachments.filter((attachment) => attachment.kind === "image").length;
}

function isBoundary(char: string | undefined): boolean {
  return char === undefined || /\s/.test(char);
}

/** References for `count` new images, numbered from `firstNumber`, in place of the selection. */
export function insertImageReferences(
  { text, selection }: ComposerInputSnapshot,
  firstNumber: number,
  count: number,
): ComposerInputSnapshot {
  if (count <= 0) return { text, selection };
  const start = Math.min(selection.start, selection.end);
  let end = Math.max(selection.start, selection.end);
  const references = Array.from({ length: count }, (_, index) =>
    imageReference(firstNumber + index),
  ).join(" ");
  const inserted = `${isBoundary(text[start - 1]) ? "" : " "}${references} `;
  if (text[end] === " ") end += 1;
  const caret = start + inserted.length;
  return {
    text: text.slice(0, start) + inserted + text.slice(end),
    selection: { start: caret, end: caret },
  };
}

/** Renumbers references after `removed` so each still names the image at its position. */
function renumberAfter(text: string, removed: number): string {
  return text.replace(REFERENCE, (match, digits: string) =>
    Number(digits) > removed ? imageReference(Number(digits) - 1) : match,
  );
}

/**
 * Removes the removed image's references, each with one adjacent space, and renumbers later
 * ones. The caret lands where the last removed reference was.
 */
export function removeImageReference(
  { text, selection }: ComposerInputSnapshot,
  number: number,
): ComposerInputSnapshot {
  const reference = imageReference(number).replace(/[[\]]/g, "\\$&");
  const pattern = new RegExp(`${reference} | ${reference}(?! )|${reference}`, "g");
  let removedLength = 0;
  let caret: number | null = null;
  const stripped = text.replace(pattern, (match: string, offset: number) => {
    caret = offset - removedLength;
    removedLength += match.length;
    return "";
  });
  const renumbered = renumberAfter(stripped, number);
  if (caret === null) {
    const unchanged = Math.min(selection.start, renumbered.length);
    return { text: renumbered, selection: { start: unchanged, end: unchanged } };
  }
  const result = caret >= renumbered.length ? renumbered.trimEnd() : renumbered;
  const at = Math.min(caret, result.length);
  return { text: result, selection: { start: at, end: at } };
}
