import { getErrorMessage } from "@getpaseo/protocol/error-utils";
import lt from "semver/functions/lt.js";
import valid from "semver/functions/valid.js";
import { isVersionMismatch } from "@/desktop/updates/desktop-updates";
import type { LocalDaemonServerIdState } from "@/hooks/use-is-local-daemon";
import type { DesktopReleases } from "@/hosts/latest-desktop-release";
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
function canUpdateDesktopApp(status: HostRuntimeConnectionStatus, serverInfo: UpdateInfo): boolean {
  return (
    status === "online" &&
    serverInfo.desktopManaged === true &&
    serverInfo.features?.desktopAppUpdate === true
  );
}

export interface HostUpdate {
  kind: HostUpdateKind;
  latest: string;
}

interface HostUpdateInput {
  status: HostRuntimeConnectionStatus;
  serverInfo:
    | Pick<
        DaemonServerInfo,
        | "desktopManaged"
        | "features"
        | "version"
        | "desktopAppReleaseChannel"
        | "daemonUpdateSource"
      >
    | null
    | undefined;
  isLocalDaemon: boolean;
  latestDaemonReleases: LatestDaemonReleases;
  desktopReleases: DesktopReleases | null;
}

// The channel is a plain string on the wire; an app or daemon from before it, or a channel this
// app does not know, is compared with Stable.
function desktopReleaseForChannel(
  releases: DesktopReleases,
  channel: string | undefined,
): string | null {
  return channel === "beta" ? releases.beta : releases.stable;
}

// This app's own daemon is excluded: asking it to update would close this app before the other hosts finish.
function resolveDesktopAppUpdate(input: HostUpdateInput): HostUpdate | null {
  const { serverInfo, desktopReleases } = input;
  if (!serverInfo || input.isLocalDaemon || desktopReleases === null) return null;
  if (!canUpdateDesktopApp(input.status, serverInfo)) return null;
  const latest = desktopReleaseForChannel(desktopReleases, serverInfo.desktopAppReleaseChannel);
  return latest !== null && isDaemonBehind(serverInfo.version, latest)
    ? { kind: "desktopApp", latest }
    : null;
}

function resolveDaemonUpdate(input: HostUpdateInput): HostUpdate | null {
  const { serverInfo } = input;
  if (!serverInfo || !canBatchUpdateDaemon(input.status, serverInfo)) return null;
  const latest = resolveLatestDaemonVersion(
    serverInfo.daemonUpdateSource,
    input.latestDaemonReleases,
  );
  return latest !== null && isDaemonBehind(serverInfo.version, latest)
    ? { kind: "daemon", latest }
    : null;
}

export function resolveHostUpdate(input: HostUpdateInput): HostUpdate | null {
  return resolveDesktopAppUpdate(input) ?? resolveDaemonUpdate(input);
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

// FORK(matchy-cli-update-source): fork hosts install the CLI tarball from a matchy233/paseo
// release, so their newest version is the fork's Latest release, not npm's.
const FORK_RELEASE_PREFIX = "https://github.com/matchy233/paseo/releases/";
// React Native's URL accepts any string, so a scheme prefix is what marks a URL spec.
const URL_SCHEME = /^[a-z][a-z\d+.-]*:/i;

export interface LatestDaemonReleases {
  npm: string | null;
  forkRelease: string | null;
}

// Any other URL has no release feed the app can read, so it never counts as behind.
export function resolveLatestDaemonVersion(
  updateSource: string | undefined,
  latest: LatestDaemonReleases,
): string | null {
  if (updateSource === undefined || !URL_SCHEME.test(updateSource)) return latest.npm;
  return updateSource.startsWith(FORK_RELEASE_PREFIX) ? latest.forkRelease : null;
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
