import type { Command, Editor, JSONContent } from "@tiptap/core";
import { newlineInCode, splitBlockKeepMarks } from "@tiptap/pm/commands";
import {
  Fragment,
  type MarkType,
  type Node as ProseMirrorNode,
  type ResolvedPos,
  Slice,
} from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import {
  convertCodeFenceOnEnter,
  exitCodeBlockOnClosingFence,
  exitCodeBlockOnTrailingBlankLines,
  indentCodeBlock,
  indentedNewlineInCodeBlock,
  selectionInOneCodeBlock,
} from "./code-block";
import {
  buildTiptapContent,
  flatToMarkdown,
  flatToPm,
  markdownToFlat,
  pmToFlat,
  serializedMarkdownOffset,
  serializeEditorDoc,
  splitOrLiftListItem,
  stepCaretAcrossStyledEdge,
  surroundSelectionWithMark,
} from "./doc";
import { inlineMarkdownUnitMarks, MARKDOWN_SOURCE_MARK } from "./inline-markdown";
import { collapseShownMarkdownSource } from "./markdown-source";
import { markAsClipboardEdit } from "./undo-grouping";

export interface MarkdownSelection {
  start: number;
  end: number;
}

/** The selection as offsets into the serialized Markdown source. */
export function markdownSelection(editor: Editor): MarkdownSelection {
  const map = serializeEditorDoc(editor.state.doc);
  const { from, to } = editor.state.selection;
  return {
    start: flatToMarkdown(map, pmToFlat(map, from)),
    end: flatToMarkdown(map, pmToFlat(map, to)),
  };
}

/**
 * `source` is the text the offsets were measured in. Placing the caret can show Markdown
 * markers, so the second pass places it again in the shown source.
 */
export function selectMarkdownRange(
  editor: Editor,
  source: string,
  selection: MarkdownSelection,
): void {
  for (let pass = 0; pass < 2; pass += 1) {
    const map = serializeEditorDoc(editor.state.doc);
    const position = (offset: number) =>
      flatToPm(map, markdownToFlat(map, serializedMarkdownOffset(source, map.value, offset)));
    const from = position(selection.start);
    const to = position(selection.end);
    const current = editor.state.selection;
    if (pass > 0 && current.from === from && current.to === to) return;
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)),
    );
  }
}

function hasAncestor($pos: ResolvedPos, name: string): boolean {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === name) return true;
  }
  return false;
}

export function isInCodeBlock(view: EditorView): boolean {
  return view.state.selection.$from.parent.type.spec.code === true;
}

/** The run of shown Markdown source around `offset` in the caret's textblock. */
function sourceRegionAt(
  parent: ProseMirrorNode,
  sourceType: MarkType,
  offset: number,
): { from: number; to: number } | undefined {
  const regions: { from: number; to: number }[] = [];
  parent.forEach((child, childOffset) => {
    if (!sourceType.isInSet(child.marks)) return;
    const last = regions.at(-1);
    if (last?.to === childOffset) last.to += child.nodeSize;
    else regions.push({ from: childOffset, to: childOffset + child.nodeSize });
  });
  return regions.find(({ from, to }) => from <= offset && offset <= to);
}

/** Inline code, including inline code shown as its Markdown source. */
function isInInlineCode(view: EditorView): boolean {
  const { $from } = view.state.selection;
  const { schema } = view.state;
  if (schema.marks.code?.isInSet($from.marks())) return true;
  const sourceType = schema.marks[MARKDOWN_SOURCE_MARK];
  const region = sourceType && sourceRegionAt($from.parent, sourceType, $from.parentOffset);
  if (!region) return false;
  const units = inlineMarkdownUnitMarks(
    $from.parent.textBetween(region.from, region.to, undefined, "\uFFFC"),
  );
  const at = $from.parentOffset - region.from;
  return Boolean(units[at - 1]?.includes("code") || units[at]?.includes("code"));
}

/** Pasted links stay literal inside code. */
export function isInCode(view: EditorView): boolean {
  return isInCodeBlock(view) || isInInlineCode(view);
}

function insertAsText(view: EditorView, text: string): void {
  const { from, to } = view.state.selection;
  view.dispatch(
    markAsClipboardEdit(view.state.tr.insertText(text, from, to), "paste").scrollIntoView(),
  );
}

/** Inline content for text that parses to one paragraph, otherwise its blocks. */
function clipboardContent(text: string, nested: boolean, literal: boolean): JSONContent[] {
  const blocks = buildTiptapContent(
    text,
    literal ? { literalText: true } : { blocks: !nested },
  ) as JSONContent[];
  const [first] = blocks;
  return blocks.length === 1 && first?.type === "paragraph" ? (first.content ?? []) : blocks;
}

const insertBlocksAtSelection =
  (content: JSONContent[]): Command =>
  ({ tr, commands }) => {
    const nodes = content.map((json) => tr.doc.type.schema.nodeFromJSON(json));
    if (nodes.length < 2 || !nodes.every((node) => node.isBlock)) {
      return commands.insertContent(content);
    }
    // Open paragraph edges join the caret's line and the text after it, as typed lines do.
    const open = (node: ProseMirrorNode) => (node.type.name === "paragraph" ? 1 : 0);
    tr.replaceSelection(new Slice(Fragment.from(nodes), open(nodes[0]!), open(nodes.at(-1)!)));
    return true;
  };

/** Moves the caret after a pasted rule, so the next keystroke cannot replace it. */
const leavePastedRule: Command = ({ tr }) => {
  const { selection } = tr;
  if (!(selection instanceof NodeSelection) || !selection.node.isBlock) return true;
  if (!tr.doc.resolve(selection.to).nodeAfter?.isTextblock) {
    tr.insert(selection.to, tr.doc.type.schema.nodes.paragraph!.create());
  }
  tr.setSelection(TextSelection.create(tr.doc, selection.to + 1));
  return true;
};

function insertClipboardBlocks(
  editor: Editor,
  text: string,
  nested: boolean,
  literal = false,
): void {
  const content = clipboardContent(text, nested, literal);
  if (content.length === 0) return;
  editor
    .chain()
    .command(({ tr }) => {
      markAsClipboardEdit(tr, "paste");
      return true;
    })
    // Pasted lines would split shown Markdown, so parse it first.
    .command(collapseShownMarkdownSource)
    .command(insertBlocksAtSelection(content))
    .command(leavePastedRule)
    .scrollIntoView()
    .run();
}

/** Inserts pasted or dropped text at the selection, parsed as Markdown unless `literal`. */
export function insertClipboardText(editor: Editor, text: string, literal = false): boolean {
  if (!text) return false;
  const { view } = editor;
  if (literal) {
    insertClipboardBlocks(editor, text, false, true);
    return true;
  }
  if (isInCodeBlock(view)) {
    insertAsText(view, text);
    return true;
  }
  // Shown Markdown source is parsed when the caret leaves, so paste one line into it as text.
  const sourceType = view.state.schema.marks[MARKDOWN_SOURCE_MARK];
  if (sourceType?.isInSet(view.state.selection.$from.marks()) && !text.includes("\n")) {
    insertAsText(view, text);
    return true;
  }
  const $from = view.state.selection.$from;
  const nested = ["listItem", "taskItem", "blockquote"].some((name) => hasAncestor($from, name));
  insertClipboardBlocks(editor, text, nested);
  return true;
}

function handleCodeBlockEnter(view: EditorView): boolean {
  const dispatch = (tr: typeof view.state.tr) => view.dispatch(tr.scrollIntoView());
  return (
    exitCodeBlockOnClosingFence(view.state, dispatch) ||
    exitCodeBlockOnTrailingBlankLines(view) ||
    indentedNewlineInCodeBlock(view.state, dispatch) ||
    newlineInCode(view.state, dispatch)
  );
}

/** A plain Enter inside a fenced code block types a newline instead of sending. */
export function isCodeBlockEnter(view: EditorView, event: KeyboardEvent): boolean {
  return (
    event.key === "Enter" &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.isComposing &&
    selectionInOneCodeBlock(view.state)
  );
}

/** Enter in a list item adds or ends an item; on an empty quote line it ends the quote. */
function continueListOrLeaveQuote(editor: Editor, view: EditorView): boolean {
  if (editor.isActive("taskItem") || editor.isActive("listItem")) {
    if (splitOrLiftListItem(editor, collapseShownMarkdownSource)) return true;
  }
  const { $from } = view.state.selection;
  if (!hasAncestor($from, "blockquote") || $from.parent.content.size > 0) return false;
  return editor.commands.lift("blockquote");
}

/** Enter the composer did not take for sending: a new line, list item or block exit. */
export function handleEditorEnter(editor: Editor, view: EditorView, event: KeyboardEvent): boolean {
  if (selectionInOneCodeBlock(view.state)) return handleCodeBlockEnter(view);
  if (!event.metaKey && !event.ctrlKey && convertCodeFenceOnEnter(view.state, view.dispatch)) {
    return true;
  }
  if (continueListOrLeaveQuote(editor, view)) return true;
  // Parse shown Markdown first, or the split leaves each half with one delimiter.
  return editor
    .chain()
    .command(collapseShownMarkdownSource)
    .command(({ state, dispatch }) => splitBlockKeepMarks(state, dispatch))
    .scrollIntoView()
    .run();
}

export function handleCodeBlockTab(view: EditorView, event: KeyboardEvent): boolean {
  if (event.key !== "Tab" || event.metaKey || event.ctrlKey) return false;
  if (!selectionInOneCodeBlock(view.state)) return false;
  return indentCodeBlock(view.state, event.shiftKey ? "out" : "in", view.dispatch);
}

const ARROW_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/** -1 or 1 for an unmodified arrow key, otherwise null. */
function plainArrowDirection(event: KeyboardEvent): -1 | 1 | null {
  if (!ARROW_KEYS.has(event.key)) return null;
  if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.isComposing) {
    return null;
  }
  return event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
}

/** A styled edge has two caret stops at one position; arrows visit both. */
export function handleStyledEdgeArrow(view: EditorView, event: KeyboardEvent): boolean {
  const direction = plainArrowDirection(event);
  if (direction === null || !view.state.selection.empty) return false;
  const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
  // At document edges, Up/Down may cross markers without changing position.
  const edge =
    direction === -1
      ? TextSelection.atStart(view.state.doc).from
      : TextSelection.atEnd(view.state.doc).to;
  if (!horizontal && view.state.selection.from !== edge) return false;
  const step = stepCaretAcrossStyledEdge(view.state, direction);
  if (!step) return false;
  view.dispatch(step);
  return true;
}

const SURROUND_CLOSE: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "'": "'",
  '"': '"',
  "“": "”",
  "`": "`",
  "<": ">",
  "«": "»",
  "*": "*",
  _: "_",
};

function touchesStyledOrAtom(view: EditorView, from: number, to: number): boolean {
  let touches = false;
  view.state.doc.nodesBetween(from, to, (node) => {
    if (
      (node.isAtom && node.isInline && !node.isText) ||
      (node.isText && node.marks.some((mark) => mark.type.name !== MARKDOWN_SOURCE_MARK))
    ) {
      touches = true;
      return false;
    }
    return true;
  });
  return touches;
}

/** Compose preedit updates replace a range even without a user selection. */
function replacesUserSelection(view: EditorView, from: number, to: number): boolean {
  const { selection } = view.state;
  return (
    selection instanceof TextSelection &&
    !selection.empty &&
    selection.from === from &&
    selection.to === to
  );
}

/** Typing an opening bracket, quote or delimiter over a selection wraps it. */
export function surroundSelection(
  view: EditorView,
  from: number,
  to: number,
  text: string,
): boolean {
  const closer = SURROUND_CLOSE[text];
  if (!closer || view.composing || !replacesUserSelection(view, from, to)) return false;
  if (touchesStyledOrAtom(view, from, to)) return false;
  const markTr = surroundSelectionWithMark(view.state, from, to, text);
  if (markTr) {
    view.dispatch(markTr);
    return true;
  }
  const tr = view.state.tr.insertText(closer, to).insertText(text, from);
  tr.setSelection(TextSelection.create(tr.doc, from + text.length, to + text.length));
  view.dispatch(tr);
  return true;
}
