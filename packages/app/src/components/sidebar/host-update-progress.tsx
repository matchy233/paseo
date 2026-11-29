import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { type HostUpdateStage, hostUpdateProgressStore } from "@/hosts/host-update-progress";

type Translate = ReturnType<typeof useTranslation>["t"];

function describeStage(t: Translate, stage: HostUpdateStage): string {
  switch (stage.kind) {
    case "starting":
      return t("sidebar.hostUpdate.stageStarting");
    case "checking":
      return t("sidebar.hostUpdate.stageChecking");
    case "downloading":
      return stage.percent === null
        ? t("sidebar.hostUpdate.stageDownloading")
        : t("sidebar.hostUpdate.stageDownloadingPercent", { percent: stage.percent });
    case "installing":
      return t("sidebar.hostUpdate.stageInstalling");
    case "restarting":
      return t("sidebar.hostUpdate.stageRestarting");
    case "done":
      return t("sidebar.hostUpdate.stageDone", { version: stage.version });
    case "failed":
      return t("sidebar.hostUpdate.stageFailed");
  }
}

export function HostUpdateProgress({ title }: { title: string }) {
  const { t } = useTranslation();
  const entries = useSyncExternalStore(
    hostUpdateProgressStore.subscribe,
    hostUpdateProgressStore.getSnapshot,
  );
  return (
    <View style={styles.lines}>
      <Text style={styles.message}>{title}</Text>
      {entries.map(({ serverId, label, stage }) => (
        <Text key={serverId} style={styles.host}>
          {t("sidebar.hostUpdate.progressHost", { host: label, stage: describeStage(t, stage) })}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  lines: {
    alignItems: "flex-start",
    gap: theme.spacing[1],
  },
  message: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  host: {
    color: theme.colors.mutedForeground,
    fontSize: theme.fontSize.sm,
  },
}));
