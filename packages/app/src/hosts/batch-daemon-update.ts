import { getErrorMessage } from "@getpaseo/protocol/error-utils";
import lt from "semver/functions/lt.js";
import valid from "semver/functions/valid.js";
import { isVersionMismatch } from "@/desktop/updates/desktop-updates";
import type { LocalDaemonServerIdState } from "@/hooks/use-is-local-daemon";
import type { HostRuntimeConnectionStatus } from "@/runtime/host-runtime";
import type { DaemonServerInfo } from "@/stores/session-store";
import type { HostProfile } from "@/types/host-connection";

type UpdateTarget = Pick<HostProfile, "serverId" | "label">;
type UpdateInfo = Pick<DaemonServerInfo, "desktopManaged" | "features">;

export type HostUpdateKind = "daemon" | "desktopApp";

export type LocalDaemon = { known: false } | { known: true; serverId: string | null };

// The desktop app always has a local daemon, so a missing id there means it is not loaded yet.
export function resolveLocalDaemon(
  state: LocalDaemonServerIdState,
  isDesktopApp: boolean,
): LocalDaemon {
  if (state.status !== "resolved") return { known: false };
  if (isDesktopApp && state.serverId === null) return { known: false };
  return { known: true, serverId: state.serverId };
}

// COMPAT(desktopAppUpdate): added after v0.18.1-matchy.3, remove gate after 2027-05-28.
export function canUpdateDesktopApp(
  status: HostRuntimeConnectionStatus,
  serverInfo: UpdateInfo | null | undefined,
): boolean {
  return (
    status === "online" &&
    serverInfo?.desktopManaged === true &&
    serverInfo.features?.desktopAppUpdate === true
  );
}

// This app's own daemon is excluded: asking it to update would close this app before the other hosts finish.
export function resolveHostUpdateKind(input: {
  status: HostRuntimeConnectionStatus;
  serverInfo: Pick<DaemonServerInfo, "desktopManaged" | "features" | "version"> | null | undefined;
  isLocalDaemon: boolean;
  latestDaemonVersion: string | null;
  latestDesktopVersion: string | null;
}): HostUpdateKind | null {
  const { status, serverInfo } = input;
  const version = serverInfo?.version ?? null;
  if (
    !input.isLocalDaemon &&
    canUpdateDesktopApp(status, serverInfo) &&
    isDaemonBehind(version, input.latestDesktopVersion)
  ) {
    return "desktopApp";
  }
  if (
    canBatchUpdateDaemon(status, serverInfo) &&
    isDaemonBehind(version, input.latestDaemonVersion)
  ) {
    return "daemon";
  }
  return null;
}

export function canBatchUpdateDaemon(
  status: HostRuntimeConnectionStatus,
  serverInfo: UpdateInfo | null | undefined,
): boolean {
  return (
    status === "online" &&
    serverInfo?.features?.daemonSelfUpdate === true &&
    serverInfo.desktopManaged !== true
  );
}

export function isDaemonBehind(version: string | null, latestVersion: string | null): boolean {
  const current = valid(version);
  const latest = valid(latestVersion);
  return current !== null && latest !== null && lt(current, latest);
}

// A desktop app's daemon ships with it; a remote one runs official npm, which a -matchy.N app version never equals.
export function shouldOfferDaemonUpdate(input: {
  appVersion: string | null;
  daemonVersion: string | null;
  latestVersion: string | null;
  desktopManaged: boolean;
  supportsSelfUpdate: boolean;
}): boolean {
  if (input.desktopManaged) return isVersionMismatch(input.appVersion, input.daemonVersion);
  return input.supportsSelfUpdate && isDaemonBehind(input.daemonVersion, input.latestVersion);
}

export async function updateSelectedDaemons<T extends UpdateTarget>(
  hosts: readonly T[],
  update: (host: T) => Promise<{ workerVersion: string }>,
) {
  const results = await Promise.all(
    hosts.map(async (host) => {
      try {
        const { workerVersion } = await update(host);
        return { status: "updated", label: host.label, version: workerVersion } as const;
      } catch (error) {
        return { status: "failed", label: host.label, error: getErrorMessage(error) } as const;
      }
    }),
  );
  return {
    updated: results.flatMap((result) =>
      result.status === "updated" ? [{ label: result.label, version: result.version }] : [],
    ),
    failed: results.flatMap((result) =>
      result.status === "failed" ? [{ label: result.label, error: result.error }] : [],
    ),
  };
}
