import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { suggestSshAliases, useSshConfigAliases } from "@/hosts/ssh-aliases";

const MAX_SUGGESTIONS = 6;

function SuggestionRow({ alias, onPick }: { alias: string; onPick: (alias: string) => void }) {
  const handlePress = useCallback(() => onPick(alias), [alias, onPick]);
  return (
    <PressHighlight
      accessibilityRole="button"
      onPress={handlePress}
      style={styles.row}
      highlightStyle={styles.rowPressed}
      testID={`ssh-alias-suggestion-${alias}`}
    >
      <Text style={styles.rowText} numberOfLines={1}>
        {alias}
      </Text>
    </PressHighlight>
  );
}

/** Host aliases from `~/.ssh/config` that match `query`; renders nothing when none match. */
export function SshAliasSuggestions({
  query,
  onPick,
}: {
  query: string;
  onPick: (alias: string) => void;
}) {
  const { t } = useTranslation();
  const aliases = useSshConfigAliases();
  const suggestions = useMemo(
    () => suggestSshAliases(aliases, query).slice(0, MAX_SUGGESTIONS),
    [aliases, query],
  );
  if (suggestions.length === 0) return null;
  return (
    <View style={styles.container} testID="ssh-alias-suggestions">
      <Text style={styles.label}>{t("settings.host.sshDestination.fromConfig")}</Text>
      <View style={styles.list}>
        {suggestions.map((alias) => (
          <SuggestionRow key={alias} alias={alias} onPick={onPick} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    gap: theme.spacing[1],
  },
  label: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  list: {
    borderRadius: theme.borderRadius.md,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    overflow: "hidden",
  },
  row: {
    paddingVertical: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
  },
  rowPressed: {
    backgroundColor: theme.colors.interactionHighlight,
  },
  rowText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
}));
