import { forwardRef } from "react";
import { withUnistyles } from "react-native-unistyles";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import type { ComposerEditorProps } from "./editor.types";

const ThemedTextInput = withUnistyles(EditingTextInput, (theme) => ({
  placeholderTextColor: theme.colors.foregroundExtraMuted,
}));

export const ComposerEditor = forwardRef<EditingTextInputHandle, ComposerEditorProps>(
  function ComposerEditorNative(props, ref) {
    const { markdown: _markdown, monospace: _monospace, ...inputProps } = props;
    return <ThemedTextInput {...inputProps} ref={ref} multiline />;
  },
);
