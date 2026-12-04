export type RichTextMark = "bold" | "italic" | "strike" | "code";

export interface RichTextLink {
  readonly href: string;
  readonly autolink: boolean;
}

export interface RichTextSpan {
  text: string;
  marks: RichTextMark[];
  link?: RichTextLink;
}

export interface InlineUnit {
  readonly marks: RichTextMark[];
  readonly link?: RichTextLink;
}

export const RICH_TEXT_DELIMITERS: Record<RichTextMark, string> = {
  bold: "**",
  italic: "*",
  strike: "~~",
  code: "`",
};

/** A run of `text` from `start` to `end` that parses with `marks` and optional `link`. */
interface SourcePiece {
  start: number;
  end: number;
  marks: RichTextMark[];
  link?: RichTextLink;
}

export function sameLink(left: RichTextLink | undefined, right: RichTextLink | undefined): boolean {
  if (!left || !right) return left === right;
  return left.href === right.href && left.autolink === right.autolink;
}

function sameMarks(left: readonly RichTextMark[], right: readonly RichTextMark[]): boolean {
  return left.length === right.length && left.every((mark, index) => mark === right[index]);
}

function sameSpanStyle(
  leftMarks: readonly RichTextMark[],
  leftLink: RichTextLink | undefined,
  rightMarks: readonly RichTextMark[],
  rightLink: RichTextLink | undefined,
): boolean {
  return sameMarks(leftMarks, rightMarks) && sameLink(leftLink, rightLink);
}

function hasControlOrWhitespace(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || /\s/.test(text[i]!)) return true;
  }
  return false;
}

export function isAllowedLinkHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed || hasControlOrWhitespace(trimmed)) return false;
  if (/^(?:\/(?!\/)|\.{1,2}\/|#)/.test(trimmed)) return true;
  try {
    const protocol = new URL(trimmed).protocol;
    return protocol === "http:" || protocol === "https:" || protocol === "mailto:";
  } catch {
    return false;
  }
}

const TRAILING_URL_PUNCTUATION = new Set([
  ".",
  ",",
  ";",
  ":",
  "!",
  "?",
  "'",
  '"',
  "，",
  "。",
  "；",
  "：",
  "！",
  "？",
  "、",
  "”",
  "’",
  "》",
  "」",
  "』",
  "】",
  "）",
]);

function hasUnmatchedClosingBracket(raw: string, end: number, closeChar: ")" | "]"): boolean {
  const openChar = closeChar === ")" ? "(" : "[";
  let balance = 0;
  for (let i = 0; i < end; i += 1) {
    if (raw[i] === openChar) balance += 1;
    else if (raw[i] === closeChar) balance -= 1;
  }
  return balance < 0;
}

function trimBareUrlCandidate(raw: string, activeDelimiters?: ReadonlySet<string>): string {
  let end = raw.length;
  while (end > 0) {
    const ch = raw[end - 1]!;
    if (TRAILING_URL_PUNCTUATION.has(ch) || activeDelimiters?.has(ch)) {
      end -= 1;
    } else if ((ch === ")" || ch === "]") && hasUnmatchedClosingBracket(raw, end, ch)) {
      end -= 1;
    } else {
      break;
    }
  }
  return raw.slice(0, end);
}

const BARE_URL_START = /^https?:\/\/[^\s<>"'`\uFFFC\u3000-\u303F\u4E00-\u9FFF\uFF00-\uFFEF]+/;
const BARE_URL_CHAR_BEFORE = /[A-Za-z0-9_:/]/;

export function matchBareUrl(
  text: string,
  index: number,
  activeDelimiters?: ReadonlySet<string>,
): { end: number; href: string } | null {
  if (index > 0 && BARE_URL_CHAR_BEFORE.test(text[index - 1]!)) return null;
  const match = BARE_URL_START.exec(text.slice(index));
  if (!match) return null;
  const candidate = trimBareUrlCandidate(match[0], activeDelimiters);
  if (candidate.length <= "https://".length) return null;
  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return null;
    }
  } catch {
    return null;
  }
  return { end: index + candidate.length, href: candidate };
}

export function findBareUrls(text: string): Array<{ start: number; end: number; href: string }> {
  const results: Array<{ start: number; end: number; href: string }> = [];
  let index = text.indexOf("http");
  while (index !== -1) {
    const match = matchBareUrl(text, index);
    if (match) {
      results.push({ start: index, end: match.end, href: match.href });
      index = text.indexOf("http", match.end);
    } else {
      index = text.indexOf("http", index + 4);
    }
  }
  return results;
}

function scanBacktickClose(text: string, start: number): number {
  const run = text.slice(start).match(/^`+/)![0];
  const close = text.indexOf(run, start + run.length);
  if (
    run.length === 1 &&
    close > start + 1 &&
    !text.slice(start, close).includes("\n") &&
    text[close + 1] !== "`"
  ) {
    return close + 1;
  }
  return start + run.length;
}

function scanLinkLabelEnd(text: string, start: number): number {
  let cursor = start;
  while (cursor < text.length) {
    const ch = text[cursor]!;
    if (ch === "\n") return -1;
    if (ch === "\\") {
      cursor = Math.min(cursor + 2, text.length);
      continue;
    }
    if (ch === "`") {
      cursor = scanBacktickClose(text, cursor);
      continue;
    }
    if (ch === "[") return -1;
    if (ch === "]") return cursor;
    cursor += 1;
  }
  return -1;
}

function scanAngleDestination(
  text: string,
  openParen: number,
): { end: number; href: string } | null {
  const closeAngle = text.indexOf(">", openParen + 2);
  if (closeAngle === -1 || text[closeAngle + 1] !== ")") return null;
  const href = text.slice(openParen + 2, closeAngle);
  return isAllowedLinkHref(href) ? { end: closeAngle + 2, href } : null;
}

function scanLinkDestination(
  text: string,
  openParen: number,
): { end: number; href: string } | null {
  if (text[openParen] !== "(") return null;
  if (text[openParen + 1] === "<") return scanAngleDestination(text, openParen);
  let depth = 0;
  for (let cursor = openParen + 1; cursor < text.length; cursor += 1) {
    const ch = text[cursor]!;
    if (/\s/.test(ch)) return null;
    if (ch === "(") {
      depth += 1;
      if (depth > 1) return null;
    } else if (ch === ")") {
      if (depth === 0) {
        const href = text.slice(openParen + 1, cursor);
        return isAllowedLinkHref(href) ? { end: cursor + 1, href } : null;
      }
      depth -= 1;
    }
  }
  return null;
}

export function matchMarkdownLink(
  text: string,
  index: number,
): { labelStart: number; labelEnd: number; end: number; href: string } | null {
  if (text[index] !== "[" || text[index - 1] === "!") return null;
  const labelEnd = scanLinkLabelEnd(text, index + 1);
  if (labelEnd <= index + 1 || !text.slice(index + 1, labelEnd).trim()) return null;
  const dest = scanLinkDestination(text, labelEnd + 1);
  if (!dest) return null;
  return { labelStart: index + 1, labelEnd, end: dest.end, href: dest.href };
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

  constructor(
    private readonly text: string,
    private readonly outerLink?: RichTextLink,
  ) {
    this.literalRuns = literalUnderscoreRuns(text);
  }

  parse(): SourcePiece[] {
    let index = 0;
    while (index < this.text.length) index = this.step(index);
    while (this.stack.length > 0) {
      const frame = this.stack.pop()!;
      this.push(frame.start, frame.start + frame.delimiter.length, [], this.outerLink);
      for (const piece of frame.pieces) {
        this.push(piece.start, piece.end, piece.marks, piece.link);
      }
    }
    return this.root;
  }

  private push(
    start: number,
    end: number,
    marks: RichTextMark[] = [],
    link: RichTextLink | undefined = this.outerLink,
  ): void {
    if (end <= start) return;
    const pieces = this.stack.at(-1)?.pieces ?? this.root;
    const last = pieces.at(-1);
    if (last?.end === start && sameSpanStyle(last.marks, last.link, marks, link)) last.end = end;
    else pieces.push({ start, end, marks, ...(link ? { link } : {}) });
  }

  /** Consumes the unit at `index` and returns the index after it. */
  private step(index: number): number {
    const char = this.text[index]!;
    if (char === "\\") {
      this.push(index, Math.min(index + 2, this.text.length));
      return index + 2;
    }
    if (char === "`") return this.backtickRun(index);
    const linkedEnd = this.stepLinkOrUrl(index, char);
    if (linkedEnd !== null) return linkedEnd;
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

  private stepLinkOrUrl(index: number, char: string): number | null {
    if (this.outerLink) return null;
    if (char === "[") return this.stepMarkdownLink(index);
    if (char !== "h") return null;
    const activeDelimiters =
      this.stack.length > 0 ? new Set(this.stack.map((frame) => frame.delimiter[0]!)) : undefined;
    const bare = matchBareUrl(this.text, index, activeDelimiters);
    if (!bare) return null;
    this.push(index, bare.end, [], { href: bare.href, autolink: true });
    return bare.end;
  }

  private stepMarkdownLink(index: number): number | null {
    const mdLink = matchMarkdownLink(this.text, index);
    if (!mdLink) return null;
    const inner = new InlinePieceParser(this.text.slice(mdLink.labelStart, mdLink.labelEnd), {
      href: mdLink.href,
      autolink: false,
    }).parse();
    for (const piece of inner) {
      this.push(
        mdLink.labelStart + piece.start,
        mdLink.labelStart + piece.end,
        piece.marks,
        piece.link,
      );
    }
    return mdLink.end;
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
          this.push(piece.start, piece.end, [top.mark, ...piece.marks], piece.link);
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
function parseInlineMarkdownPieces(text: string, outerLink?: RichTextLink): SourcePiece[] {
  return new InlinePieceParser(text, outerLink).parse();
}

export function parseInlineMarkdown(
  text: string,
  options?: { link?: RichTextLink },
): RichTextSpan[] {
  const spans: RichTextSpan[] = [];
  for (const { start, end, marks, link } of parseInlineMarkdownPieces(text, options?.link)) {
    const last = spans.at(-1);
    if (last && sameSpanStyle(last.marks, last.link, marks, link)) {
      last.text += text.slice(start, end);
    } else {
      spans.push({ text: text.slice(start, end), marks, ...(link ? { link } : {}) });
    }
  }
  return spans;
}

/** Marks text the composer shows as editable Markdown source while the caret is in it. */
export const MARKDOWN_SOURCE_MARK = "markdownSource";

export function inlineMarkdownUnits(text: string): Array<InlineUnit | null> {
  const result: Array<InlineUnit | null> = Array.from({ length: text.length }, () => null);
  for (const { start, end, marks, link } of parseInlineMarkdownPieces(text)) {
    const unit: InlineUnit = link ? { marks, link } : { marks };
    result.fill(unit, start, end);
  }
  return result;
}

/** Marks for each UTF-16 unit of `text`, or null for a delimiter that parsing drops. */
export function inlineMarkdownUnitMarks(text: string): Array<RichTextMark[] | null> {
  return inlineMarkdownUnits(text).map((unit) => (unit ? unit.marks : null));
}
