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
  type PendingAppUpdate,
  resolvePendingAppUpdate,
} from "@/desktop/updates/pending-app-update";
import { useDesktopAppUpdater } from "@/desktop/updates/use-desktop-app-updater";
import type { HostProfile } from "@/types/host-connection";
import {
  getHostRuntimeStore,
  useHostRuntimeConnectionStatuses,
  useHosts,
} from "@/runtime/host-runtime";
import { updateConnectedDaemon } from "@/screens/settings/daemon-lifecycle";
import { useSessionStore } from "@/stores/session-store";
import { confirmDialog } from "@/utils/confirm-dialog";
import { useSidebarAppToast } from "./sidebar-toast-region";

type Translate = ReturnType<typeof useTranslation>["t"];
type HostTarget = HostProfile & { version: string };

function describeAction(t: Translate, appUpdate: PendingAppUpdate | null, hostCount: number) {
  if (appUpdate === null) return t("sidebar.hostUpdate.action", { count: hostCount });
  if (hostCount === 0) return t("sidebar.hostUpdate.appAction");
  return t("sidebar.hostUpdate.appAndHostsAction", { count: hostCount });
}

function describePlan(
  t: Translate,
  hosts: readonly HostTarget[],
  latestVersion: string | null,
  appUpdate: PendingAppUpdate | null,
) {
  const hostLines =
    hosts.length === 0
      ? []
      : [
          t("sidebar.hostUpdate.confirmMessage", { version: latestVersion }),
          ...hosts.map(({ label, version }) =>
            t("sidebar.hostUpdate.hostVersion", {
              host: label,
              current: version,
              latest: latestVersion,
            }),
          ),
        ];
  const appLines =
    appUpdate === null
      ? []
      : [
          t("sidebar.hostUpdate.appVersion", {
            current: appUpdate.current ?? "—",
            latest: appUpdate.latest,
          }),
          t("sidebar.hostUpdate.appRestartNote"),
        ];
  return [...hostLines, ...appLines].join("\n");
}

function useOutdatedHosts(): { targets: HostTarget[]; latestVersion: string | null } {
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
  return { targets, latestVersion };
}

function updateOneHost(t: Translate, { serverId }: { serverId: string }) {
  const snapshot = getHostRuntimeStore().getSnapshot(serverId);
  if (snapshot?.connectionStatus !== "online" || !snapshot.client) {
    throw new Error(t("settings.host.daemon.update.offlineMessage"));
  }
  if (!canBatchUpdateDaemon("online", snapshot.client.getLastServerInfoMessage())) {
    throw new Error(t("settings.host.daemon.update.unavailableMessage"));
  }
  return updateConnectedDaemon(serverId, snapshot.client, crypto.randomUUID());
}

export function useBatchHostUpdate() {
  const { t } = useTranslation();
  const toast = useSidebarAppToast();
  const { targets, latestVersion } = useOutdatedHosts();
  const appUpdater = useDesktopAppUpdater();
  const appUpdate = resolvePendingAppUpdate(appUpdater.status, appUpdater.availableUpdate);
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const dismissFailure = useRef<(() => void) | null>(null);
  const handleDismissFailure = useCallback(() => dismissFailure.current?.(), []);
  const actionLabel = describeAction(t, appUpdate, targets.length);

  function showFailure(lines: string[]) {
    dismissFailure.current = toast.show(
      <View style={styles.result}>
        <Text style={styles.message}>{lines.filter(Boolean).join("\n")}</Text>
        <Button size="sm" variant="ghost" onPress={handleDismissFailure}>
          {t("common.actions.dismiss")}
        </Button>
      </View>,
      { variant: "error", durationMs: null, testID: "sidebar-host-update-result" },
    );
  }

  async function updateHosts(appWaits: boolean): Promise<boolean> {
    const dismissProgress = toast.show(t("sidebar.hostUpdate.pending"), {
      variant: "info",
      durationMs: null,
      testID: "sidebar-host-update-progress",
    });
    const results = await updateSelectedDaemons(targets, (host) => updateOneHost(t, host)).finally(
      dismissProgress,
    );
    const updated = results.updated.map(({ label, version }) => `${label} (${version})`);
    const success = updated.length
      ? t("sidebar.hostUpdate.updated", { hosts: updated.join(", ") })
      : "";
    if (results.failed.length === 0) {
      toast.show(success, { variant: "success", testID: "sidebar-host-update-result" });
      return true;
    }
    showFailure([
      t("sidebar.hostUpdate.failed"),
      ...results.failed.map(({ label, error }) => `${label} — ${error}`),
      success,
      appWaits ? t("sidebar.hostUpdate.appSkipped") : "",
    ]);
    return false;
  }

  async function installApp() {
    const result = await appUpdater.installUpdate();
    if (result && !result.installed) {
      showFailure([result.errorMessage ?? result.message]);
    }
  }

  async function updateAll() {
    if (pendingRef.current || (targets.length === 0 && appUpdate === null)) return;
    pendingRef.current = true;
    setPending(true);

    try {
      const confirmed = await confirmDialog({
        title: actionLabel,
        message: describePlan(t, targets, latestVersion, appUpdate),
        confirmLabel: actionLabel,
        cancelLabel: t("common.actions.cancel"),
      });
      if (!confirmed) return;
      // This app restarts to install, so it goes last and only after every host succeeded.
      const hostsUpdated = targets.length === 0 || (await updateHosts(appUpdate !== null));
      if (appUpdate !== null && hostsUpdated) await installApp();
    } catch (error) {
      console.error("[Sidebar] Could not start host updates", error);
      toast.error(t("settings.host.daemon.update.dialogFailedMessage"));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  const pendingLabel =
    targets.length === 0 ? t("sidebar.hostUpdate.appPending") : t("sidebar.hostUpdate.pending");
  return {
    visible: pending || targets.length > 0 || appUpdate !== null,
    pending,
    label: pending ? pendingLabel : actionLabel,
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
