import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { ScrollView } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { EditingTextInputHandle } from "@/components/ui/text-input";
import { linkedClipboardMarkdown } from "@/composer/pasted-text";
import { collectImageFilesFromClipboardData } from "@/utils/image-attachments-from-files";
import { openExternalUrl } from "@/utils/open-external-url";
import type { ComposerEditorProps } from "./editor.types";
import { buildDocJson, serializeClipboardSlice, serializeEditorDoc } from "./rich-text/doc";
import {
  handleCodeBlockTab,
  handleEditorEnter,
  handleStyledEdgeArrow,
  insertClipboardText,
  isCodeBlockEnter,
  isInCode,
  type MarkdownSelection,
  markdownSelection,
  selectMarkdownRange,
  surroundSelection,
} from "./rich-text/editor-commands";
import {
  COMPOSER_EDITOR_CLASS,
  COMPOSER_EDITOR_HOST_CLASS,
  installComposerEditorStyles,
} from "./rich-text/editor-styles.web";
import { createComposerExtensions, createLiteralExtensions } from "./rich-text/extensions";

const SCROLLER_DATASET = { composerScroller: "" } as const;
// `pmono` exempts monospace input from the app-wide interface font rule.
const MONOSPACE_SCROLLER_DATASET = { composerScroller: "", pmono: "" } as const;

interface EditorBridge {
  props: ComposerEditorProps;
  text: string;
  selection: MarkdownSelection;
  /** Set while the owner replaces the text; it publishes that change itself. */
  replacing: boolean;
}

function sameSelection(left: MarkdownSelection, right: MarkdownSelection): boolean {
  return left.start === right.start && left.end === right.end;
}

/** Reports a user edit to the owner: the new Markdown first, then the caret measured in it. */
function publishEdit(editor: Editor, bridge: EditorBridge, docChanged: boolean): void {
  if (bridge.replacing || editor.view.composing) return;
  if (docChanged) {
    const text = serializeEditorDoc(editor.state.doc).value;
    if (text !== bridge.text) {
      bridge.text = text;
      bridge.props.onChangeText(text);
    }
  }
  const selection = markdownSelection(editor);
  if (sameSelection(selection, bridge.selection)) return;
  bridge.selection = selection;
  bridge.props.onSelectionChange({ nativeEvent: { selection } });
}

function replaceEditorText(
  editor: Editor,
  bridge: EditorBridge,
  text: string,
  selection: MarkdownSelection,
  recordHistory: boolean,
): void {
  bridge.replacing = true;
  try {
    editor
      .chain()
      .command(({ tr }) => {
        if (!recordHistory) tr.setMeta("addToHistory", false);
        return true;
      })
      .setContent(buildDocJson(text, { literalText: !bridge.props.markdown }), {
        emitUpdate: false,
      })
      .run();
    selectMarkdownRange(editor, text, selection);
  } finally {
    bridge.replacing = false;
  }
  bridge.text = text;
  bridge.selection = selection;
}

/** The owner's key handling (autocomplete, send) runs first and claims a key by preventing it. */
function ownerTakesKey(bridge: EditorBridge, event: KeyboardEvent): boolean {
  bridge.props.onKeyPress?.({ nativeEvent: event, preventDefault: () => event.preventDefault() });
  return event.defaultPrevented;
}

function handleKeyDown(editor: Editor, bridge: EditorBridge, event: KeyboardEvent): boolean {
  const { view } = editor;
  if (event.isComposing || event.keyCode === 229) return false;
  if (isCodeBlockEnter(view, event)) return handleEditorEnter(editor, view, event);
  if (ownerTakesKey(bridge, event)) return true;
  if (event.key !== "Enter")
    return handleCodeBlockTab(view, event) || handleStyledEdgeArrow(view, event);
  return !event.metaKey && !event.ctrlKey && handleEditorEnter(editor, view, event);
}

function handlePaste(editor: Editor, markdown: boolean, event: ClipboardEvent): boolean {
  const data = event.clipboardData;
  if (!data) return false;
  // Images belong to the composer's attachment handler on the same element.
  if (collectImageFilesFromClipboardData(data).length > 0) return true;
  const linked = markdown && !isInCode(editor.view) ? linkedClipboardMarkdown(data) : null;
  return insertClipboardText(editor, linked ?? data.getData("text/plain"), !markdown);
}

function handleDrop(
  editor: Editor,
  markdown: boolean,
  view: EditorView,
  event: DragEvent,
  moved: boolean,
): boolean {
  const data = event.dataTransfer;
  // Files and drags that start inside the editor keep ProseMirror's own drop.
  if (moved || view.dragging || !data || data.files.length > 0) return false;
  const text = data.getData("text/plain");
  const target = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!text || !target || !view.state.doc.resolve(target.pos).parent.inlineContent) return false;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target.pos)));
  // Handling the drop skips ProseMirror's own focus call.
  view.focus();
  return insertClipboardText(editor, text, !markdown);
}

/**
 * The scroller's padding is part of the input, as a textarea's is: a press there places the caret
 * at the nearest text instead of leaving the editor unfocused.
 */
function focusFromScrollerPadding(editor: Editor, scroller: HTMLElement, event: MouseEvent): void {
  const { view } = editor;
  if (event.button !== 0 || !view.editable || view.dom.contains(event.target as Node)) return;
  // The stable gutter counts as padding until the draft overflows and a scrollbar fills it.
  const scrollerBounds = scroller.getBoundingClientRect();
  const onScrollbar =
    (scroller.scrollHeight > scroller.clientHeight &&
      event.clientX >= scrollerBounds.left + scroller.clientLeft + scroller.clientWidth) ||
    (scroller.scrollWidth > scroller.clientWidth &&
      event.clientY >= scrollerBounds.top + scroller.clientTop + scroller.clientHeight);
  if (onScrollbar) return;
  event.preventDefault();
  const bounds = view.dom.getBoundingClientRect();
  const target = view.posAtCoords({
    left: Math.min(Math.max(event.clientX, bounds.left), bounds.right - 1),
    top: Math.min(Math.max(event.clientY, bounds.top), bounds.bottom - 1),
  });
  if (target) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target.pos)));
  }
  view.focus();
}

function useScrollerPaddingFocus(editor: Editor): void {
  useEffect(() => {
    const scroller = editor.view.dom.closest<HTMLElement>("[data-composer-scroller]");
    if (!scroller) return;
    const onMouseDown = (event: MouseEvent) => focusFromScrollerPadding(editor, scroller, event);
    scroller.addEventListener("mousedown", onMouseDown);
    return () => scroller.removeEventListener("mousedown", onMouseDown);
  }, [editor]);
}

type AttributeProps = Pick<ComposerEditorProps, "accessibilityLabel" | "editable" | "dataSet">;

function editorAttributes(props: AttributeProps): Record<string, string> {
  return {
    class: COMPOSER_EDITOR_CLASS,
    role: "textbox",
    "aria-multiline": "true",
    "aria-label": props.accessibilityLabel,
    ...(props.editable ? {} : { "aria-readonly": "true" }),
    ...Object.fromEntries(
      Object.entries(props.dataSet).map(([key, value]) => [
        `data-${key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}`,
        value,
      ]),
    ),
  };
}

function useComposerTiptap(bridge: EditorBridge): Editor {
  const editorRef = useRef<Editor | null>(null);
  const { markdown } = bridge.props;
  const placeholder = () => bridge.props.placeholder;
  const editor = useEditor(
    {
      extensions: markdown
        ? createComposerExtensions({
            placeholder,
            onOpenLink: (href) => {
              void openExternalUrl(href);
            },
          })
        : createLiteralExtensions({ placeholder }),
      content: buildDocJson(bridge.text, { literalText: !markdown }),
      editable: bridge.props.editable,
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      // The composer parses pasted and dropped text itself; paste rules would restyle literal `*`.
      enablePasteRules: false,
      editorProps: {
        attributes: editorAttributes(bridge.props),
        clipboardTextSerializer: (slice, view) => serializeClipboardSlice(slice, view.state),
        handleKeyDown: (_view, event) => handleKeyDown(editorRef.current!, bridge, event),
        handleTextInput: (view, from, to, text) => surroundSelection(view, from, to, text),
        handlePaste: (_view, event) => handlePaste(editorRef.current!, markdown, event),
        handleDrop: (view, event, _slice, moved) =>
          handleDrop(editorRef.current!, markdown, view, event, moved),
        handleDOMEvents: {
          // ProseMirror applies the composed text without leaving composition first.
          compositionend: () => {
            setTimeout(() => {
              const current = editorRef.current;
              if (current && !current.isDestroyed) publishEdit(current, bridge, true);
            });
            return false;
          },
        },
      },
      onTransaction: ({
        editor: current,
        transaction,
      }: {
        editor: Editor;
        transaction: Transaction;
      }) => publishEdit(current, bridge, transaction.docChanged),
      onFocus: () => bridge.props.onFocus(),
      onBlur: () => bridge.props.onBlur(),
    },
    [markdown],
  );
  editorRef.current = editor;
  return editor!;
}

installComposerEditorStyles();

/**
 * The web composer: Markdown renders while typing, and the text it reports, stores and sends
 * stays Markdown source. Native platforms keep the plain text input in `editor.tsx`.
 */
export const ComposerEditor = forwardRef<EditingTextInputHandle, ComposerEditorProps>(
  function ComposerEditorWeb(props, ref) {
    const bridgeRef = useRef<EditorBridge | null>(null);
    bridgeRef.current ??= {
      props,
      text: props.initialValue,
      selection: { start: props.initialValue.length, end: props.initialValue.length },
      replacing: false,
    };
    const bridge = bridgeRef.current;
    bridge.props = props;
    const editor = useComposerTiptap(bridge);
    useScrollerPaddingFocus(editor);

    const { editable, accessibilityLabel, dataSet, placeholder } = props;
    useEffect(() => {
      editor.setEditable(editable, false);
      editor.setOptions({
        editorProps: {
          ...editor.options.editorProps,
          attributes: editorAttributes({ editable, accessibilityLabel, dataSet }),
        },
      });
    }, [editor, editable, accessibilityLabel, dataSet]);

    useEffect(() => {
      // Placeholder decorations recompute on the next transaction.
      editor.view.dispatch(editor.state.tr.setMeta("composerPlaceholder", placeholder));
    }, [editor, placeholder]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => editor.view.focus(),
        blur: () => editor.view.dom.blur(),
        isFocused: () => editor.view.hasFocus(),
        getText: () => bridge.text,
        replaceText: (text, selection) =>
          replaceEditorText(
            editor,
            bridge,
            text,
            selection ?? { start: text.length, end: text.length },
            true,
          ),
        setSelection: (selection) => {
          bridge.replacing = true;
          try {
            selectMarkdownRange(editor, bridge.text, selection);
          } finally {
            bridge.replacing = false;
          }
          bridge.selection = selection;
        },
        reset: () => replaceEditorText(editor, bridge, "", { start: 0, end: 0 }, false),
        getNativeRef: () => editor.view.dom,
      }),
      [bridge, editor],
    );

    return (
      <ScrollView
        style={props.style}
        contentContainerStyle={styles.content}
        scrollEnabled={props.scrollEnabled}
        dataSet={props.monospace ? MONOSPACE_SCROLLER_DATASET : SCROLLER_DATASET}
      >
        <EditorContent editor={editor} className={COMPOSER_EDITOR_HOST_CLASS} />
      </ScrollView>
    );
  },
);

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
  },
});
