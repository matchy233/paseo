import { forwardRef } from "react";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import type { ComposerEditorProps } from "./editor.types";

export const ComposerEditor = forwardRef<EditingTextInputHandle, ComposerEditorProps>(
  function ComposerEditorNative(props, ref) {
    const { markdown: _markdown, monospace: _monospace, ...inputProps } = props;
    return <EditingTextInput {...inputProps} ref={ref} multiline placeholderTone="extraMuted" />;
  },
);
