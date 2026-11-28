import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Pencil } from "lucide-react-native";
import { validateSshHost } from "@getpaseo/protocol/ssh-transport";
import { AdaptiveRenameModal } from "@/components/rename-modal";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { useHostMutations } from "@/runtime/host-runtime";
import { settingsStyles } from "@/styles/settings";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { resolveHostSshDestination, type HostProfile } from "@/types/host-connection";

const ThemedPencil = withUnistyles(Pencil);

const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

export function HostSshDestinationSection({ host }: { host: HostProfile }) {
  const { t } = useTranslation();
  const { setHostSshDestination } = useHostMutations();
  const [isEditing, setIsEditing] = useState(false);
  const destination = resolveHostSshDestination(host);

  const openEditor = useCallback(() => setIsEditing(true), []);
  const closeEditor = useCallback(() => setIsEditing(false), []);
  const handleSubmit = useCallback(
    (value: string) => setHostSshDestination(host.serverId, value),
    [host.serverId, setHostSshDestination],
  );
  const validate = useCallback(
    (value: string) => {
      try {
        validateSshHost(value);
        return null;
      } catch {
        return t("settings.host.sshDestination.invalid");
      }
    },
    [t],
  );

  return (
    <SettingsSection title={t("settings.host.sshDestination.title")}>
      <View style={settingsStyles.card} testID="host-ssh-destination">
        <View style={settingsStyles.row}>
          <View style={settingsStyles.rowContent}>
            <Text style={settingsStyles.rowTitle}>{t("settings.host.sshDestination.label")}</Text>
            <Text style={settingsStyles.rowHint}>{t("settings.host.sshDestination.hint")}</Text>
          </View>
          <View style={styles.value}>
            <Text style={styles.valueText} numberOfLines={1}>
              {destination ?? t("settings.host.sshDestination.notSet")}
            </Text>
            <ToolbarButton
              onPress={openEditor}
              label={t("settings.host.sshDestination.editLabel")}
              testID="host-ssh-destination-edit-button"
            >
              <ThemedPencil size={ICON_SIZE.sm} uniProps={mutedColorMapping} />
            </ToolbarButton>
          </View>
        </View>
      </View>
      <AdaptiveRenameModal
        visible={isEditing}
        title={t("settings.host.sshDestination.modalTitle")}
        initialValue={destination ?? ""}
        placeholder={t("settings.host.sshDestination.placeholder")}
        submitLabel={t("settings.host.sshDestination.submit")}
        validate={validate}
        onClose={closeEditor}
        onSubmit={handleSubmit}
        testID="host-ssh-destination-modal"
      />
    </SettingsSection>
  );
}

const styles = StyleSheet.create((theme) => ({
  value: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flexShrink: 1,
  },
  valueText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    flexShrink: 1,
  },
}));
