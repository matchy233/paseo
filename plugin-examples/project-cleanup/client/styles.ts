import type { PluginTheme } from "@getpaseo/plugin";
import { Platform, type TextStyle, type ViewStyle } from "react-native";
import { withAlpha } from "./model";

const MONO = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
});

export type Tone = "neutral" | "danger" | "success";

export function toneColor(theme: PluginTheme, tone: Tone): string {
  if (tone === "danger") return theme.colors.statusDanger;
  if (tone === "success") return theme.colors.statusSuccess;
  return theme.colors.foregroundMuted;
}

function button(theme: PluginTheme, compact: boolean, tone: "neutral" | "danger" | "confirm") {
  const danger = theme.colors.statusDanger;
  const base: ViewStyle = {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: compact ? 44 : 32,
    paddingHorizontal: compact ? 16 : 12,
    borderRadius: 999,
    borderWidth: 1,
  };
  const colors = {
    neutral: {
      borderColor: theme.colors.border,
      rest: "transparent",
      hover: theme.colors.surface2,
    },
    danger: {
      borderColor: theme.colors.border,
      rest: "transparent",
      hover: withAlpha(danger, 0.1),
    },
    confirm: { borderColor: danger, rest: withAlpha(danger, 0.14), hover: withAlpha(danger, 0.24) },
  }[tone];
  return {
    rest: { ...base, borderColor: colors.borderColor, backgroundColor: colors.rest },
    hover: { ...base, borderColor: colors.borderColor, backgroundColor: colors.hover },
    disabled: {
      ...base,
      borderColor: colors.borderColor,
      backgroundColor: colors.rest,
      opacity: 0.5,
    },
    text: {
      color: tone === "neutral" ? theme.colors.foreground : danger,
      fontSize: compact ? 14 : 13,
      fontWeight: "500",
    } satisfies TextStyle,
    icon: tone === "neutral" ? theme.colors.foreground : danger,
  };
}

export type ButtonTone = "neutral" | "danger" | "confirm";
export type ButtonStyles = ReturnType<typeof button>;

function callout(theme: PluginTheme, tone: Tone): ViewStyle {
  const color = toneColor(theme, tone);
  return {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: tone === "neutral" ? theme.colors.border : withAlpha(color, 0.5),
    backgroundColor: tone === "neutral" ? theme.colors.surface1 : withAlpha(color, 0.08),
  };
}

function row(theme: PluginTheme, compact: boolean, divider: boolean, fill: string): ViewStyle {
  return {
    flexDirection: "row",
    alignItems: compact ? "flex-start" : "center",
    gap: 12,
    minHeight: compact ? 64 : 52,
    paddingVertical: compact ? 12 : 10,
    paddingHorizontal: 16,
    backgroundColor: fill,
    borderTopWidth: divider ? 1 : 0,
    borderTopColor: theme.colors.border,
  };
}

export function createStyles(theme: PluginTheme, compact: boolean) {
  const { colors } = theme;
  const selected = withAlpha(colors.accent, 0.08);
  const selectedHover = withAlpha(colors.accent, 0.14);
  const rowFills = {
    rest: "transparent",
    hover: colors.surface2,
    selected,
    selectedHover,
  };
  const rows = (divider: boolean) => ({
    rest: row(theme, compact, divider, rowFills.rest),
    hover: row(theme, compact, divider, rowFills.hover),
    selected: row(theme, compact, divider, rowFills.selected),
    selectedHover: row(theme, compact, divider, rowFills.selectedHover),
  });
  const checkbox: ViewStyle = {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: compact ? 1 : 0,
  };
  const chip: ViewStyle = {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  };
  const headLabel: TextStyle = {
    color: colors.foregroundMuted,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  };
  const cells = {
    nameCell: { flex: 1, minWidth: 0, gap: 2 },
    countCell: { width: 116 },
    kindCell: { width: 76 },
  } satisfies Record<string, ViewStyle>;
  return {
    ...cells,
    headName: { ...headLabel, flex: 1, minWidth: 0 } satisfies TextStyle,
    headCount: { ...headLabel, width: 116 } satisfies TextStyle,
    headKind: { ...headLabel, width: 76 } satisfies TextStyle,
    root: { flex: 1, backgroundColor: colors.surface0 } satisfies ViewStyle,
    content: {
      width: "100%",
      maxWidth: 720,
      alignSelf: "center",
      padding: compact ? 16 : 24,
      gap: 16,
    } satisfies ViewStyle,
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      flexWrap: "wrap",
      gap: 8,
    } satisfies ViewStyle,
    headerTitle: { flexDirection: "row", alignItems: "center", gap: 8 } satisfies ViewStyle,
    title: {
      color: colors.foreground,
      fontSize: 16,
      lineHeight: 24,
      fontWeight: "500",
    } satisfies TextStyle,
    body: { color: colors.foreground, fontSize: 14, lineHeight: 20 } satisfies TextStyle,
    bodyStrong: {
      color: colors.foreground,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: "500",
    } satisfies TextStyle,
    muted: { color: colors.foregroundMuted, fontSize: 13, lineHeight: 18 } satisfies TextStyle,
    path: {
      color: colors.foregroundMuted,
      fontSize: 12,
      lineHeight: 18,
      fontFamily: MONO,
    } satisfies TextStyle,
    card: {
      backgroundColor: colors.surface1,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    } satisfies ViewStyle,
    toolbar: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 12,
      minHeight: compact ? 60 : 52,
      paddingVertical: 8,
      paddingHorizontal: 16,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    } satisfies ViewStyle,
    toolbarSelect: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      minHeight: compact ? 44 : 32,
    } satisfies ViewStyle,
    spacer: { flexGrow: 1 } satisfies ViewStyle,
    confirmBar: {
      flexDirection: compact ? "column" : "row",
      alignItems: compact ? "stretch" : "center",
      gap: compact ? 12 : 8,
      paddingVertical: 12,
      paddingHorizontal: 16,
      backgroundColor: withAlpha(colors.statusDanger, 0.08),
      borderBottomWidth: 1,
      borderBottomColor: withAlpha(colors.statusDanger, 0.4),
    } satisfies ViewStyle,
    confirmText: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      flex: compact ? undefined : 1,
    } satisfies ViewStyle,
    confirmLabel: {
      color: colors.statusDanger,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: "500",
      flexShrink: 1,
    } satisfies TextStyle,
    confirmActions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      gap: 8,
    } satisfies ViewStyle,
    tableHead: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 8,
      paddingHorizontal: 16,
      backgroundColor: colors.surface0,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    } satisfies ViewStyle,
    hoverTarget: { position: "relative" } satisfies ViewStyle,
    row: rows(false),
    rowDivided: rows(true),
    checkboxSlot: { width: 18, alignItems: "center" } satisfies ViewStyle,
    checkboxOff: {
      ...checkbox,
      borderColor: colors.foregroundMuted,
      backgroundColor: "transparent",
    } satisfies ViewStyle,
    checkboxOn: {
      ...checkbox,
      borderColor: colors.accent,
      backgroundColor: colors.accent,
    } satisfies ViewStyle,
    checkIcon: colors.accentForeground,
    stackCell: { flex: 1, minWidth: 0, gap: 6 } satisfies ViewStyle,
    pills: { flexDirection: "row", flexWrap: "wrap", gap: 6 } satisfies ViewStyle,
    pill: {
      ...chip,
      borderColor: colors.border,
      backgroundColor: colors.surface2,
    } satisfies ViewStyle,
    pillText: { color: colors.foregroundMuted, fontSize: 12, lineHeight: 16 } satisfies TextStyle,
    countChip: {
      ...chip,
      alignSelf: "center",
      borderColor: colors.border,
      backgroundColor: colors.surface2,
    } satisfies ViewStyle,
    countChipActive: {
      ...chip,
      alignSelf: "center",
      borderColor: withAlpha(colors.accent, 0.5),
      backgroundColor: withAlpha(colors.accent, 0.12),
    } satisfies ViewStyle,
    countChipText: {
      color: colors.foregroundMuted,
      fontSize: 12,
      lineHeight: 16,
      fontVariant: ["tabular-nums"],
    } satisfies TextStyle,
    countChipTextActive: {
      color: colors.foreground,
      fontSize: 12,
      lineHeight: 16,
      fontWeight: "500",
      fontVariant: ["tabular-nums"],
    } satisfies TextStyle,
    calloutNeutral: callout(theme, "neutral"),
    calloutDanger: callout(theme, "danger"),
    calloutSuccess: callout(theme, "success"),
    calloutBody: { flex: 1, gap: 4 } satisfies ViewStyle,
    failureList: { gap: 6, marginTop: 4 } satisfies ViewStyle,
    failureItem: { gap: 0 } satisfies ViewStyle,
    empty: {
      alignItems: "center",
      gap: 6,
      paddingVertical: 40,
      paddingHorizontal: 24,
    } satisfies ViewStyle,
    loading: { minHeight: 240 } satisfies ViewStyle,
    mutedIcon: colors.foregroundMuted,
    buttons: {
      neutral: button(theme, compact, "neutral"),
      danger: button(theme, compact, "danger"),
      confirm: button(theme, compact, "confirm"),
    },
    iconButton: {
      width: compact ? 44 : 28,
      height: compact ? 44 : 28,
      marginTop: compact ? -12 : -4,
      marginRight: compact ? -12 : -4,
      borderRadius: 999,
      alignItems: "center",
      justifyContent: "center",
    } satisfies ViewStyle,
    iconButtonHover: {
      width: compact ? 44 : 28,
      height: compact ? 44 : 28,
      marginTop: compact ? -12 : -4,
      marginRight: compact ? -12 : -4,
      borderRadius: 999,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.surface2,
    } satisfies ViewStyle,
  };
}

export type Styles = ReturnType<typeof createStyles>;
