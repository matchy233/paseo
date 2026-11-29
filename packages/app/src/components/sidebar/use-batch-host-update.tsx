import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@/components/ui/button";
import { getIsElectron } from "@/constants/platform";
import {
  canBatchUpdateDaemon,
  type HostUpdateKind,
  resolveHostUpdateKind,
  resolveLocalDaemon,
  updateSelectedDaemons,
} from "@/hosts/batch-daemon-update";
import { type DesktopAppUpdateRefusal, updateDesktopAppHost } from "@/hosts/desktop-app-update";
import {
  clearHostUpdateProgress,
  resolveDaemonUpdateStage,
  resolveDesktopAppUpdateStage,
  setHostUpdateStage,
  startHostUpdateProgress,
} from "@/hosts/host-update-progress";
import { useLatestDaemonRelease } from "@/hosts/latest-daemon-release";
import { useLatestDesktopRelease } from "@/hosts/latest-desktop-release";
import { useLocalDaemonServerIdState } from "@/hooks/use-is-local-daemon";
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
import { type DaemonServerInfo, useSessionStore } from "@/stores/session-store";
import { confirmDialog } from "@/utils/confirm-dialog";
import { HostUpdateProgress } from "./host-update-progress";
import { useSidebarAppToast } from "./sidebar-toast-region";

type Translate = ReturnType<typeof useTranslation>["t"];
type HostTarget = HostProfile & { version: string; kind: HostUpdateKind };

function describeAction(t: Translate, appUpdate: PendingAppUpdate | null, hostCount: number) {
  if (appUpdate === null) return t("sidebar.hostUpdate.action", { count: hostCount });
  if (hostCount === 0) return t("sidebar.hostUpdate.appAction");
  return t("sidebar.hostUpdate.appAndHostsAction", { count: hostCount });
}

function describeHostSection(
  t: Translate,
  hosts: readonly HostTarget[],
  confirmMessage: string,
  latestVersion: string | null,
) {
  if (hosts.length === 0) return [];
  return [
    confirmMessage,
    ...hosts.map(({ label, version }) =>
      t("sidebar.hostUpdate.hostVersion", { host: label, current: version, latest: latestVersion }),
    ),
  ];
}

function describePlan(
  t: Translate,
  hosts: readonly HostTarget[],
  latest: { daemon: string | null; desktop: string | null },
  appUpdate: PendingAppUpdate | null,
) {
  const daemonLines = describeHostSection(
    t,
    hosts.filter(({ kind }) => kind === "daemon"),
    t("sidebar.hostUpdate.confirmMessage", { version: latest.daemon }),
    latest.daemon,
  );
  const desktopLines = describeHostSection(
    t,
    hosts.filter(({ kind }) => kind === "desktopApp"),
    t("sidebar.hostUpdate.desktopConfirmMessage", { version: latest.desktop }),
    latest.desktop,
  );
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
  return [daemonLines, desktopLines, appLines]
    .filter((lines) => lines.length > 0)
    .map((lines) => lines.join("\n"))
    .join("\n\n");
}

function toUpdateTarget(
  host: HostProfile,
  input: Parameters<typeof resolveHostUpdateKind>[0],
): HostTarget[] {
  const kind = resolveHostUpdateKind(input);
  const version = input.serverInfo?.version ?? null;
  return kind !== null && version !== null ? [{ ...host, version, kind }] : [];
}

function useOutdatedHosts(): {
  targets: HostTarget[];
  latestDaemonVersion: string | null;
  latestDesktopVersion: string | null;
} {
  const hosts = useHosts();
  const ids = useMemo(() => hosts.map(({ serverId }) => serverId), [hosts]);
  const statuses = useHostRuntimeConnectionStatuses(ids);
  const latestDaemonVersion = useLatestDaemonRelease();
  const latestDesktopVersion = useLatestDesktopRelease();
  // Until the local server id is known, this app's own host could pass as a remote desktop host.
  const localDaemon = resolveLocalDaemon(useLocalDaemonServerIdState(), getIsElectron());
  const localResolved = localDaemon.known;
  const localServerId = localDaemon.known ? localDaemon.serverId : null;
  // useShallow compares elements with Object.is, so return the stored references, not new objects.
  const serverInfos = useSessionStore(
    useShallow((state): (DaemonServerInfo | null)[] =>
      hosts.map(({ serverId }) => state.sessions[serverId]?.serverInfo ?? null),
    ),
  );
  const targets = useMemo(
    () =>
      hosts.flatMap((host, index) =>
        toUpdateTarget(host, {
          status: statuses.get(host.serverId) ?? "idle",
          serverInfo: serverInfos[index],
          isLocalDaemon: host.serverId === localServerId,
          latestDaemonVersion,
          latestDesktopVersion: localResolved ? latestDesktopVersion : null,
        }),
      ),
    [
      hosts,
      statuses,
      serverInfos,
      localResolved,
      localServerId,
      latestDaemonVersion,
      latestDesktopVersion,
    ],
  );
  return { targets, latestDaemonVersion, latestDesktopVersion };
}

function requireOnlineClient(t: Translate, serverId: string) {
  const snapshot = getHostRuntimeStore().getSnapshot(serverId);
  if (snapshot?.connectionStatus !== "online" || !snapshot.client) {
    throw new Error(t("settings.host.daemon.update.offlineMessage"));
  }
  return snapshot.client;
}

function updateOneHost(t: Translate, { serverId }: { serverId: string }) {
  const client = requireOnlineClient(t, serverId);
  if (!canBatchUpdateDaemon("online", client.getLastServerInfoMessage())) {
    throw new Error(t("settings.host.daemon.update.unavailableMessage"));
  }
  const requestId = crypto.randomUUID();
  const unfollow = client.on("daemon.update.progress", (message) => {
    if (message.payload.requestId !== requestId) return;
    const stage = resolveDaemonUpdateStage(message.payload.phase);
    if (stage !== null) setHostUpdateStage(serverId, stage);
  });
  return updateConnectedDaemon(serverId, client, requestId).finally(unfollow);
}

// The host is down while its installer runs and the runtime may replace its client, so read it fresh each time.
function readHostVersion(serverId: string): string | null {
  const snapshot = getHostRuntimeStore().getSnapshot(serverId);
  return snapshot?.connectionStatus === "online"
    ? (snapshot.client?.getLastServerInfoMessage()?.version ?? null)
    : null;
}

function describeDesktopRefusal(
  t: Translate,
  refusal: DesktopAppUpdateRefusal,
  error: string | null,
): string {
  switch (refusal) {
    case "notRunning":
      return t("sidebar.hostUpdate.desktopNotRunning");
    case "upToDate":
      return t("sidebar.hostUpdate.desktopUpToDate");
    case "failed":
      return error ?? t("sidebar.hostUpdate.desktopFailed");
  }
}

function updateOneDesktopApp(t: Translate, { serverId }: { serverId: string }) {
  const client = requireOnlineClient(t, serverId);
  const requestId = crypto.randomUUID();
  return updateDesktopAppHost({
    requestUpdate: () => client.requestDesktopAppUpdate(requestId),
    readVersion: () => readHostVersion(serverId),
    describeRefusal: (refusal, error) => describeDesktopRefusal(t, refusal, error),
    timeoutMessage: t("sidebar.hostUpdate.desktopTimedOut"),
    subscribeProgress: (report) =>
      client.on("daemon.desktop_app.update.progress", (message) => {
        if (message.payload.requestId !== requestId) return;
        const stage = resolveDesktopAppUpdateStage(message.payload);
        if (stage !== null) setHostUpdateStage(serverId, stage);
        report(message.payload);
      }),
  });
}

async function updateOneTarget(t: Translate, host: HostTarget) {
  try {
    const result =
      host.kind === "desktopApp"
        ? await updateOneDesktopApp(t, host)
        : await updateOneHost(t, host);
    setHostUpdateStage(host.serverId, { kind: "done", version: result.workerVersion });
    return result;
  } catch (error) {
    setHostUpdateStage(host.serverId, { kind: "failed" });
    throw error;
  }
}

export function useBatchHostUpdate() {
  const { t } = useTranslation();
  const toast = useSidebarAppToast();
  const { targets, latestDaemonVersion, latestDesktopVersion } = useOutdatedHosts();
  const appUpdater = useDesktopAppUpdater();
  const appUpdate = resolvePendingAppUpdate(appUpdater.status, appUpdater.availableUpdate);
  // Chosen when the run starts: a remote host that goes offline to install drops out of targets.
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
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
    startHostUpdateProgress(targets);
    const dismissProgress = toast.show(
      <HostUpdateProgress title={t("sidebar.hostUpdate.pending")} />,
      { variant: "info", durationMs: null, testID: "sidebar-host-update-progress" },
    );
    const results = await updateSelectedDaemons(targets, (host) =>
      updateOneTarget(t, host),
    ).finally(() => {
      dismissProgress();
      clearHostUpdateProgress();
    });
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
    setPendingLabel(
      targets.length === 0 ? t("sidebar.hostUpdate.appPending") : t("sidebar.hostUpdate.pending"),
    );

    try {
      const confirmed = await confirmDialog({
        title: actionLabel,
        message: describePlan(
          t,
          targets,
          { daemon: latestDaemonVersion, desktop: latestDesktopVersion },
          appUpdate,
        ),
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
      setPendingLabel(null);
    }
  }

  const pending = pendingLabel !== null;
  return {
    visible: pending || targets.length > 0 || appUpdate !== null,
    pending,
    label: pendingLabel ?? actionLabel,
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
