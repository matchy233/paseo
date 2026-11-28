import { getErrorMessage } from "@getpaseo/protocol/error-utils";
import lt from "semver/functions/lt.js";
import valid from "semver/functions/valid.js";
import type { HostRuntimeConnectionStatus } from "@/runtime/host-runtime";
import type { DaemonServerInfo } from "@/stores/session-store";
import type { HostProfile } from "@/types/host-connection";

type UpdateTarget = Pick<HostProfile, "serverId" | "label">;
type UpdateInfo = Pick<DaemonServerInfo, "desktopManaged" | "features">;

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
  if (version === null || latestVersion === null) return false;
  if (valid(version) === null || valid(latestVersion) === null) return false;
  return lt(version, latestVersion);
}

export async function updateSelectedDaemons(
  hosts: readonly UpdateTarget[],
  update: (host: UpdateTarget) => Promise<{ workerVersion: string }>,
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
