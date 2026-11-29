import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";
import type { SelectionState } from "./model";
import type { ButtonTone, Styles } from "./styles";

function useHover() {
  const [hovered, setHovered] = useState(false);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  return { hovered, enter, leave };
}

export function Button({
  styles,
  tone,
  label,
  icon,
  disabled = false,
  onPress,
}: {
  readonly styles: Styles;
  readonly tone: ButtonTone;
  readonly label: string;
  readonly icon?: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  const { hovered, enter, leave } = useHover();
  const look = styles.buttons[tone];
  let style: ViewStyle = look.rest;
  if (disabled) style = look.disabled;
  else if (hovered) style = look.hover;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={enter}
      onHoverOut={leave}
      style={style}
    >
      {icon ? <Icon name={icon} size={14} color={look.icon} /> : null}
      <Text style={look.text}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({
  styles,
  icon,
  label,
  color,
  onPress,
}: {
  readonly styles: Styles;
  readonly icon: string;
  readonly label: string;
  readonly color: string;
  readonly onPress: () => void;
}) {
  const { hovered, enter, leave } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onHoverIn={enter}
      onHoverOut={leave}
      style={hovered ? styles.iconButtonHover : styles.iconButton}
    >
      <Icon name={icon} size={16} color={color} />
    </Pressable>
  );
}

export function Checkbox({
  styles,
  state,
}: {
  readonly styles: Styles;
  readonly state: SelectionState;
}) {
  return (
    <View style={state === "none" ? styles.checkboxOff : styles.checkboxOn}>
      {state === "all" ? <Icon name="Check" size={12} color={styles.checkIcon} /> : null}
      {state === "some" ? <Icon name="Minus" size={12} color={styles.checkIcon} /> : null}
    </View>
  );
}

export function Pill({
  styles,
  icon,
  label,
}: {
  readonly styles: Styles;
  readonly icon: string;
  readonly label: string;
}) {
  return (
    <View style={styles.pill}>
      <Icon name={icon} size={12} color={styles.mutedIcon} />
      <Text style={styles.pillText} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function CountChip({ styles, count }: { readonly styles: Styles; readonly count: number }) {
  const active = count > 0;
  return (
    <View style={active ? styles.countChipActive : styles.countChip}>
      <Text style={active ? styles.countChipTextActive : styles.countChipText}>
        {count} selected
      </Text>
    </View>
  );
}

export function Callout({
  styles,
  style,
  icon,
  iconColor,
  alert = false,
  action,
  onDismiss,
  children,
}: {
  readonly styles: Styles;
  readonly style: ViewStyle;
  readonly icon: string;
  readonly iconColor: string;
  readonly alert?: boolean;
  readonly action?: { readonly label: string; readonly onPress: () => void };
  readonly onDismiss?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <View accessibilityRole={alert ? "alert" : undefined} style={style}>
      <Icon name={icon} size={16} color={iconColor} />
      <View style={styles.calloutBody}>{children}</View>
      {action ? (
        <Button styles={styles} tone="neutral" label={action.label} onPress={action.onPress} />
      ) : null}
      {onDismiss ? (
        <IconButton
          styles={styles}
          icon="X"
          label="Dismiss"
          color={styles.mutedIcon}
          onPress={onDismiss}
        />
      ) : null}
    </View>
  );
}

/** Hover on a plain View, press on a separate inner Pressable: docs/hover.md. */
export function SelectableRow({
  styles,
  divided,
  selected,
  disabled,
  label,
  onPress,
  children,
}: {
  readonly styles: Styles;
  readonly divided: boolean;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly label: string;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  const { hovered, enter, leave } = useHover();
  const looks = divided ? styles.rowDivided : styles.row;
  const lit = hovered && !disabled;
  let style = lit ? looks.hover : looks.rest;
  if (selected) style = lit ? looks.selectedHover : looks.selected;
  const state = useMemo(() => ({ checked: selected, disabled }), [selected, disabled]);
  return (
    <View style={styles.hoverTarget} onPointerEnter={enter} onPointerLeave={leave}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={state}
        disabled={disabled}
        onPress={onPress}
        style={style}
      >
        {children}
      </Pressable>
    </View>
  );
}

export function SelectAll({
  styles,
  state,
  disabled,
  onPress,
}: {
  readonly styles: Styles;
  readonly state: SelectionState;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const a11y = useMemo(
    () => ({ checked: state === "some" ? ("mixed" as const) : state === "all", disabled }),
    [state, disabled],
  );
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={a11y}
      disabled={disabled}
      onPress={onPress}
      style={styles.toolbarSelect}
    >
      <Checkbox styles={styles} state={state} />
      <Text style={styles.body}>{state === "all" ? "Clear selection" : "Select all"}</Text>
    </Pressable>
  );
}
