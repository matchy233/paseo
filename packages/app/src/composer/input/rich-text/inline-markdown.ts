export type RichTextMark = "bold" | "italic" | "strike" | "code";

interface RichTextSpan {
  text: string;
  marks: RichTextMark[];
}

export const RICH_TEXT_DELIMITERS: Record<RichTextMark, string> = {
  bold: "**",
  italic: "*",
  strike: "~~",
  code: "`",
};

/** A run of `text` from `start` to `end` that parses with `marks`. */
interface SourcePiece {
  start: number;
  end: number;
  marks: RichTextMark[];
}

function sameMarks(left: readonly RichTextMark[], right: readonly RichTextMark[]): boolean {
  return left.length === right.length && left.every((mark, index) => mark === right[index]);
}

// Brackets, quotes, commas, and Markdown delimiters end a URL or path token; a lone `~` does not.
const PATH_TOKEN = /(?:[\p{L}\p{N}_/.:@%+=&?#-]|(?<!~)~(?!~))+/gu;
const FILE_EXTENSION = /^\.[a-z][a-z0-9]*(?::\d+){0,2}$/i;
// `_yes_/_no_`: each side of a slash is its own emphasis span, so the word is not a path.
const EMPHASIS_ALTERNATIVES = /^_[^/]+_(?:\/_[^/]+_)+$/;
// Word characters in any script; callers pass two code units so a letter outside the BMP matches whole.
const WORD_CHARACTER_BEFORE = /[\p{L}\p{M}\p{N}_]$/u;
const WORD_CHARACTER_AFTER = /^[\p{L}\p{M}\p{N}_]/u;

/**
 * Starts of underscore runs that belong to a URL, path, or filename, not to emphasis.
 * A run ending the token stays a delimiter so emphasis wrapped around the token still closes.
 */
function literalUnderscoreRuns(text: string): Set<number> {
  const literal = new Set<number>();
  if (!text.includes("_")) return literal;
  for (const match of text.matchAll(PATH_TOKEN)) {
    const token = match[0];
    let bodyEnd = token.length;
    while (bodyEnd > 0 && ".:?".includes(token[bodyEnd - 1]!)) bodyEnd -= 1;
    if (EMPHASIS_ALTERNATIVES.test(token.slice(0, bodyEnd))) continue;
    while (bodyEnd > 0 && token[bodyEnd - 1] === "_") bodyEnd -= 1;
    const body = token.slice(0, bodyEnd);
    // A slash alone is prose (`and/_or_`); a path also has a dot, a scheme or port, or a root.
    const isPath = body.includes("/")
      ? /^~?\/|[.:]/.test(body)
      : FILE_EXTENSION.test(body.slice(body.lastIndexOf(".")));
    if (!isPath) continue;
    let closesInside = false;
    let start = body.indexOf("_");
    while (start !== -1) {
      let end = start;
      while (body[end] === "_") end += 1;
      if (start > 0) {
        literal.add(match.index + start);
        closesInside ||= !WORD_CHARACTER_AFTER.test(body.slice(end, end + 2));
      }
      start = body.indexOf("_", end);
    }
    // A leading run could only pair with a run inside the name, as in `__init__.py`.
    if (closesInside && body[0] === "_") literal.add(match.index);
  }
  return literal;
}

function delimiterMark(char: string, length: number): RichTextMark {
  if (char === "~") return "strike";
  return length === 2 ? "bold" : "italic";
}

interface DelimiterFrame {
  delimiter: string;
  mark: RichTextMark;
  start: number;
  pieces: SourcePiece[];
}

interface DelimiterRun {
  char: string;
  end: number;
  canOpen: boolean;
  canClose: boolean;
}

class InlinePieceParser {
  readonly root: SourcePiece[] = [];
  private readonly stack: DelimiterFrame[] = [];
  private readonly literalRuns: Set<number>;

  constructor(private readonly text: string) {
    this.literalRuns = literalUnderscoreRuns(text);
  }

  parse(): SourcePiece[] {
    let index = 0;
    while (index < this.text.length) index = this.step(index);
    while (this.stack.length > 0) {
      const frame = this.stack.pop()!;
      this.push(frame.start, frame.start + frame.delimiter.length);
      for (const piece of frame.pieces) this.push(piece.start, piece.end, piece.marks);
    }
    return this.root;
  }

  private push(start: number, end: number, marks: RichTextMark[] = []): void {
    if (end <= start) return;
    const pieces = this.stack.at(-1)?.pieces ?? this.root;
    const last = pieces.at(-1);
    if (last?.end === start && sameMarks(last.marks, marks)) last.end = end;
    else pieces.push({ start, end, marks });
  }

  /** Consumes the unit at `index` and returns the index after it. */
  private step(index: number): number {
    const char = this.text[index]!;
    if (char === "\\") {
      this.push(index, Math.min(index + 2, this.text.length));
      return index + 2;
    }
    if (char === "`") return this.backtickRun(index);
    if (char !== "*" && char !== "_" && char !== "~") {
      this.push(index, index + 1);
      return index + 1;
    }
    let end = index;
    while (this.text[end] === char) end += 1;
    if (this.literalRuns.has(index)) {
      this.push(index, end);
      return end;
    }
    return this.delimiterRun(index, this.describeRun(index, char, end));
  }

  private backtickRun(index: number): number {
    const { text } = this;
    const run = text.slice(index).match(/^`+/)![0];
    const close = text.indexOf(run, index + run.length);
    if (
      run.length === 1 &&
      close > index + 1 &&
      !text.slice(index, close).includes("\n") &&
      text[close + 1] !== "`"
    ) {
      this.push(index + 1, close, ["code"]);
      return close + 1;
    }
    this.push(index, index + run.length);
    return index + run.length;
  }

  private describeRun(index: number, char: string, end: number): DelimiterRun {
    const { text } = this;
    const before = text[index - 1] ?? "";
    const after = text[end] ?? "";
    const wordAfter = WORD_CHARACTER_AFTER.test(text.slice(end, end + 2));
    const wordBefore = WORD_CHARACTER_BEFORE.test(text.slice(Math.max(0, index - 2), index));
    return {
      char,
      end,
      canClose: before !== "" && !/\s/.test(before) && (char !== "_" || !wordAfter),
      canOpen: after !== "" && !/\s/.test(after) && (char !== "_" || !wordBefore),
    };
  }

  private delimiterRun(start: number, run: DelimiterRun): number {
    let index = start;
    while (index < run.end) {
      if (this.closesTop(index, run)) {
        const top = this.stack.pop()!;
        for (const piece of top.pieces) {
          this.push(piece.start, piece.end, [top.mark, ...piece.marks]);
        }
        index += top.delimiter.length;
      } else if (run.canOpen && (run.char !== "~" || run.end - index >= 2)) {
        index = this.open(index, run);
      } else {
        this.push(index, run.end);
        index = run.end;
      }
    }
    return index;
  }

  private closesTop(index: number, run: DelimiterRun): boolean {
    const top = this.stack.at(-1);
    if (!top || !run.canClose) return false;
    const opensNestedBold =
      top.mark === "italic" &&
      run.end - index === 2 &&
      run.canOpen &&
      (run.char === "*" || run.char === "_") &&
      !this.stack.some((frame) => frame.mark === "bold");
    return (
      !opensNestedBold &&
      this.text.startsWith(top.delimiter, index) &&
      index + top.delimiter.length <= run.end
    );
  }

  private open(index: number, run: DelimiterRun): number {
    const length = run.char === "~" || run.end - index >= 2 ? 2 : 1;
    const mark = delimiterMark(run.char, length);
    // Prevent self-nesting, including alternate delimiters, to bound the stack by supported styles.
    if (this.stack.some((frame) => frame.mark === mark)) {
      this.push(index, run.end);
      return run.end;
    }
    this.stack.push({ delimiter: run.char.repeat(length), mark, start: index, pieces: [] });
    return index + length;
  }
}

// Pieces keep source offsets, so callers can map parsed text back onto the
// characters it came from; parsing only drops delimiters.
function parseInlineMarkdownPieces(text: string): SourcePiece[] {
  return new InlinePieceParser(text).parse();
}

export function parseInlineMarkdown(text: string): RichTextSpan[] {
  const spans: RichTextSpan[] = [];
  for (const { start, end, marks } of parseInlineMarkdownPieces(text)) {
    const last = spans.at(-1);
    if (last && sameMarks(last.marks, marks)) {
      last.text += text.slice(start, end);
    } else {
      spans.push({ text: text.slice(start, end), marks });
    }
  }
  return spans;
}

/** Marks text the composer shows as editable Markdown source while the caret is in it. */
export const MARKDOWN_SOURCE_MARK = "markdownSource";

/** Marks for each UTF-16 unit of `text`, or null for a delimiter that parsing drops. */
export function inlineMarkdownUnitMarks(text: string): Array<RichTextMark[] | null> {
  const result: Array<RichTextMark[] | null> = Array.from({ length: text.length }, () => null);
  for (const { start, end, marks } of parseInlineMarkdownPieces(text)) {
    result.fill(marks, start, end);
  }
  return result;
}
