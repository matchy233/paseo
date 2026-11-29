import { expect, test } from "vitest";
import {
  canBatchUpdateDaemon,
  isDaemonBehind,
  resolveHostUpdateKind,
  resolveLocalDaemon,
  shouldOfferDaemonUpdate,
  updateSelectedDaemons,
} from "./batch-daemon-update";

const desktopHost = {
  status: "online",
  serverInfo: {
    version: "0.18.1-matchy.2",
    desktopManaged: true,
    features: { desktopAppUpdate: true },
  },
  isLocalDaemon: false,
  latestDaemonVersion: "0.18.1",
  latestDesktopVersion: "0.18.1-matchy.3",
} as const;

function desktopHostAt(version: string, latestDesktopVersion: string | null) {
  return {
    ...desktopHost,
    serverInfo: { ...desktopHost.serverInfo, version },
    latestDesktopVersion,
  };
}

test("a remote desktop app is offered when it is behind the fork's latest release", () => {
  expect(resolveHostUpdateKind(desktopHost)).toBe("desktopApp");
  expect(resolveHostUpdateKind(desktopHostAt("0.18.1-matchy.3", "0.18.1-matchy.3"))).toBeNull();
  expect(resolveHostUpdateKind(desktopHostAt("0.18.1-matchy.9", "0.18.1-matchy.10"))).toBe(
    "desktopApp",
  );
  expect(resolveHostUpdateKind(desktopHostAt("0.18.2-matchy.1", "0.18.1-matchy.3"))).toBeNull();
  expect(resolveHostUpdateKind({ ...desktopHost, latestDesktopVersion: null })).toBeNull();
});

test("a desktop host is not offered without the flag, offline, or when it is this app's own daemon", () => {
  const upstreamDesktop = { version: "0.18.1", desktopManaged: true, features: {} };
  expect(
    resolveHostUpdateKind({
      ...desktopHost,
      serverInfo: upstreamDesktop,
      latestDesktopVersion: "0.18.1-matchy.3",
    }),
  ).toBeNull();
  expect(resolveHostUpdateKind({ ...desktopHost, status: "offline" })).toBeNull();
  expect(resolveHostUpdateKind({ ...desktopHost, isLocalDaemon: true })).toBeNull();
  expect(resolveHostUpdateKind({ ...desktopHost, serverInfo: null })).toBeNull();
});

test("an npm host is still compared with the npm release only", () => {
  const npmHost = {
    ...desktopHost,
    serverInfo: { version: "0.17.6", features: { daemonSelfUpdate: true } },
  };
  expect(resolveHostUpdateKind(npmHost)).toBe("daemon");
  expect(resolveHostUpdateKind({ ...npmHost, latestDesktopVersion: null })).toBe("daemon");
  expect(resolveHostUpdateKind({ ...npmHost, isLocalDaemon: true })).toBe("daemon");
  expect(resolveHostUpdateKind({ ...npmHost, latestDaemonVersion: "0.17.6" })).toBeNull();
});

test("only connected hosts that support self-update qualify", () => {
  const npmDaemon = { features: { daemonSelfUpdate: true } };
  expect(canBatchUpdateDaemon("online", npmDaemon)).toBe(true);
  expect(canBatchUpdateDaemon("offline", npmDaemon)).toBe(false);
  expect(canBatchUpdateDaemon("online", null)).toBe(false);
  expect(canBatchUpdateDaemon("online", {})).toBe(false);
  expect(canBatchUpdateDaemon("online", { ...npmDaemon, desktopManaged: true })).toBe(false);
});

test("starts every selected host and retains its result when another update fails", async () => {
  const hosts = [
    { serverId: "linux", label: "Linux" },
    { serverId: "windows", label: "Windows" },
  ];
  const started: string[] = [];
  const linuxUpdate = Promise.withResolvers<{ workerVersion: string }>();
  const results = updateSelectedDaemons(hosts, ({ serverId }) => {
    started.push(serverId);
    if (serverId === "linux") return linuxUpdate.promise;
    return Promise.reject(new Error("Permission denied"));
  });

  expect(started).toEqual(["linux", "windows"]);
  linuxUpdate.resolve({ workerVersion: "2.0.0" });
  await expect(results).resolves.toEqual({
    updated: [{ label: "Linux", version: "2.0.0" }],
    failed: [{ label: "Windows", error: "Permission denied" }],
  });
});

test("a host is behind only when its daemon is older than the latest release", () => {
  expect(isDaemonBehind("0.17.6", "0.18.1")).toBe(true);
  expect(isDaemonBehind("0.18.1", "0.18.1")).toBe(false);
  expect(isDaemonBehind("0.18.2", "0.18.1")).toBe(false);
  expect(isDaemonBehind("0.18.1-beta.2", "0.18.1")).toBe(true);
  expect(isDaemonBehind("0.18.2-matchy.1", "0.18.1")).toBe(false);
  expect(isDaemonBehind(null, "0.18.1")).toBe(false);
  expect(isDaemonBehind("dev", "0.18.1")).toBe(false);
  expect(isDaemonBehind("0.17.6", null)).toBe(false);
});

test("the host page offers an update by comparing with the right source", () => {
  const remote = { desktopManaged: false, supportsSelfUpdate: true, latestVersion: "0.18.1" };
  const fork = "0.18.1-matchy.2";
  expect(shouldOfferDaemonUpdate({ ...remote, appVersion: fork, daemonVersion: "0.18.1" })).toBe(
    false,
  );
  expect(shouldOfferDaemonUpdate({ ...remote, appVersion: fork, daemonVersion: "0.17.6" })).toBe(
    true,
  );
  expect(
    shouldOfferDaemonUpdate({
      ...remote,
      supportsSelfUpdate: false,
      appVersion: fork,
      daemonVersion: "0.17.6",
    }),
  ).toBe(false);
  const local = { desktopManaged: true, supportsSelfUpdate: false, latestVersion: "0.18.1" };
  expect(shouldOfferDaemonUpdate({ ...local, appVersion: fork, daemonVersion: fork })).toBe(false);
  expect(
    shouldOfferDaemonUpdate({ ...local, appVersion: fork, daemonVersion: "0.18.1-matchy.1" }),
  ).toBe(true);
});

test("the local daemon is known only once its id is loaded, and on the desktop app only with an id", () => {
  expect(resolveLocalDaemon({ status: "loading" }, true)).toEqual({ known: false });
  expect(resolveLocalDaemon({ status: "error" }, true)).toEqual({ known: false });
  expect(resolveLocalDaemon({ status: "resolved", serverId: null }, true)).toEqual({
    known: false,
  });
  expect(resolveLocalDaemon({ status: "resolved", serverId: "srv_local" }, true)).toEqual({
    known: true,
    serverId: "srv_local",
  });
  expect(resolveLocalDaemon({ status: "resolved", serverId: null }, false)).toEqual({
    known: true,
    serverId: null,
  });
});
