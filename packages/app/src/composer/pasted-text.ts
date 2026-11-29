/** Native inputs retain their platform clipboard handling. */
export function linkedClipboardMarkdown(
  _clipboard: Pick<DataTransfer, "getData"> | null,
): string | null {
  return null;
}
