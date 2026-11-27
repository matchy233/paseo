import { useCallback, useState, type ReactNode } from "react";
import { Text, type GestureResponderEvent, type TextStyle } from "react-native";
import { isWeb } from "@/constants/platform";
import { redactedPlaceholder } from "./redaction";

// Web-only keys: React Native has no blur or cursor, so native draws the placeholder unblurred.
const SHOWN: TextStyle = isWeb ? ({ cursor: "pointer" } as TextStyle) : {};
const HIDDEN: TextStyle = isWeb
  ? ({ cursor: "pointer", filter: "blur(4px)", userSelect: "none" } as TextStyle)
  : {};

/** Inline, for use inside a <Text>. One hidden value: a press shows it, the next press hides it. */
export function RedactedText({ value }: { readonly value: string }): ReactNode {
  const [revealed, setRevealed] = useState(false);
  const handlePress = useCallback((event: GestureResponderEvent) => {
    // The value can sit inside a pressable row (a menu item); the press is for the value only.
    event.stopPropagation?.();
    setRevealed((current) => !current);
  }, []);
  return (
    <Text onPress={handlePress} style={revealed ? SHOWN : HIDDEN}>
      {revealed ? value : redactedPlaceholder(value)}
    </Text>
  );
}
