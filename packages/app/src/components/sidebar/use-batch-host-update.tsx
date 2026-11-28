import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@/components/ui/button";
import {
  canBatchUpdateDaemon,
  isDaemonBehind,
  updateSelectedDaemons,
} from "@/hosts/batch-daemon-update";
import { useLatestDaemonRelease } from "@/hosts/latest-daemon-release";
import {
  getHostRuntimeStore,
  useHostRuntimeConnectionStatuses,
  useHosts,
} from "@/runtime/host-runtime";
import { updateConnectedDaemon } from "@/screens/settings/daemon-lifecycle";
import { useSessionStore } from "@/stores/session-store";
import { confirmDialog } from "@/utils/confirm-dialog";
import { useSidebarAppToast } from "./sidebar-toast-region";

export function useBatchHostUpdate() {
  const { t } = useTranslation();
  const toast = useSidebarAppToast();
  const hosts = useHosts();
  const ids = useMemo(() => hosts.map(({ serverId }) => serverId), [hosts]);
  const statuses = useHostRuntimeConnectionStatuses(ids);
  const latestVersion = useLatestDaemonRelease();
  const versions = useSessionStore(
    useShallow((state) =>
      hosts.map(({ serverId }) => {
        const serverInfo = state.sessions[serverId]?.serverInfo;
        return canBatchUpdateDaemon(statuses.get(serverId) ?? "idle", serverInfo)
          ? (serverInfo?.version ?? null)
          : null;
      }),
    ),
  );
  const targets = useMemo(
    () =>
      hosts.flatMap((host, index) => {
        const version = versions[index] ?? null;
        return version !== null && isDaemonBehind(version, latestVersion)
          ? [{ ...host, version }]
          : [];
      }),
    [hosts, versions, latestVersion],
  );
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const dismissFailure = useRef<(() => void) | null>(null);
  const handleDismissFailure = useCallback(() => dismissFailure.current?.(), []);

  async function updateAll() {
    if (pendingRef.current || targets.length === 0) return;
    pendingRef.current = true;
    setPending(true);
    const title = t("sidebar.hostUpdate.action", { count: targets.length });

    try {
      const confirmed = await confirmDialog({
        title,
        message: [
          t("sidebar.hostUpdate.confirmMessage", { version: latestVersion }),
          ...targets.map(({ label, version }) =>
            t("sidebar.hostUpdate.hostVersion", {
              host: label,
              current: version,
              latest: latestVersion,
            }),
          ),
        ].join("\n"),
        confirmLabel: title,
        cancelLabel: t("common.actions.cancel"),
      });
      if (!confirmed) return;

      const dismissProgress = toast.show(t("sidebar.hostUpdate.pending"), {
        variant: "info",
        durationMs: null,
        testID: "sidebar-host-update-progress",
      });
      const results = await updateSelectedDaemons(targets, ({ serverId }) => {
        const snapshot = getHostRuntimeStore().getSnapshot(serverId);
        if (snapshot?.connectionStatus !== "online" || !snapshot.client) {
          throw new Error(t("settings.host.daemon.update.offlineMessage"));
        }
        if (!canBatchUpdateDaemon("online", snapshot.client.getLastServerInfoMessage())) {
          throw new Error(t("settings.host.daemon.update.unavailableMessage"));
        }
        return updateConnectedDaemon(serverId, snapshot.client, crypto.randomUUID());
      }).finally(dismissProgress);

      const updated = results.updated.map(({ label, version }) => `${label} (${version})`);
      const failed = results.failed.map(({ label, error }) => `${label} — ${error}`);
      const success = updated.length
        ? t("sidebar.hostUpdate.updated", { hosts: updated.join(", ") })
        : "";
      if (failed.length === 0) {
        toast.show(success, { variant: "success", testID: "sidebar-host-update-result" });
      } else {
        const message = [t("sidebar.hostUpdate.failed"), ...failed, success]
          .filter(Boolean)
          .join("\n");
        dismissFailure.current = toast.show(
          <View style={styles.result}>
            <Text style={styles.message}>{message}</Text>
            <Button size="sm" variant="ghost" onPress={handleDismissFailure}>
              {t("common.actions.dismiss")}
            </Button>
          </View>,
          { variant: "error", durationMs: null, testID: "sidebar-host-update-result" },
        );
      }
    } catch (error) {
      console.error("[Sidebar] Could not start host updates", error);
      toast.error(t("settings.host.daemon.update.dialogFailedMessage"));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return {
    visible: pending || targets.length > 0,
    pending,
    label: pending
      ? t("sidebar.hostUpdate.pending")
      : t("sidebar.hostUpdate.action", { count: targets.length }),
    onPress: () => void updateAll(),
  };
}

const styles = StyleSheet.create((theme) => ({
  result: {
    alignItems: "flex-start",
    gap: theme.spacing[1],
  },
  message: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
}));
