import type { StyleProp, TextStyle } from "react-native";
import type { EditingTextInputProps } from "@/components/ui/text-input";

export interface ComposerEditorKeyEvent {
  nativeEvent: {
    key: string;
    shiftKey?: boolean;
    metaKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    // Web-only: present on DOM KeyboardEvent during IME composition (CJK input).
    isComposing?: boolean;
    keyCode?: number;
  };
  preventDefault: () => void;
}

export interface ComposerEditorSelectionEvent {
  nativeEvent: { selection: { start: number; end: number } };
}

/** Text and selection offsets are always in the Markdown source the draft stores. */
export interface ComposerEditorProps {
  initialValue: string;
  /** Web only, fixed for the editor's lifetime: render Markdown, or keep every character literal. */
  markdown: boolean;
  /** Web only: code fonts, exempt from the app-wide interface font. */
  monospace: boolean;
  onChangeText: (text: string) => void;
  placeholder: string;
  accessibilityLabel: string;
  onFocus: () => void;
  onBlur: () => void;
  // The web editor hosts its text in a scroll view, whose style type rejects a text cursor.
  style: StyleProp<Omit<TextStyle, "cursor">>;
  scrollEnabled: boolean;
  editable: boolean;
  autoFocus: boolean;
  submitBehavior?: EditingTextInputProps["submitBehavior"];
  dataSet: Record<string, string>;
  onKeyPress: ((event: ComposerEditorKeyEvent) => void) | undefined;
  onSelectionChange: (event: ComposerEditorSelectionEvent) => void;
  onPasteImages: EditingTextInputProps["onPasteImages"];
  onPasteError: (message: string) => void;
}
