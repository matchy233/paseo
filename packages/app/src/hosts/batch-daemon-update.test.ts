import { expect, test } from "vitest";
import {
  canBatchUpdateDaemon,
  isDaemonBehind,
  resolveHostUpdate,
  resolveLatestDaemonVersion,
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
  latestDaemonReleases: { npm: "0.18.1", forkRelease: "0.18.1-matchy.3" },
  desktopReleases: { stable: "0.18.1-matchy.3", beta: "0.18.1-matchy.3" },
} as const;

function desktopHostAt(
  version: string,
  desktopReleases: { stable: string | null; beta: string | null } | null,
  desktopAppReleaseChannel?: string,
) {
  return {
    ...desktopHost,
    serverInfo: { ...desktopHost.serverInfo, version, desktopAppReleaseChannel },
    desktopReleases,
  };
}

const stable = (version: string | null) => ({ stable: version, beta: null });
const desktopUpdate = (latest: string) => ({ kind: "desktopApp", latest });

test("a remote desktop app is offered when it is behind the fork's latest release", () => {
  expect(resolveHostUpdate(desktopHost)).toEqual(desktopUpdate("0.18.1-matchy.3"));
  expect(resolveHostUpdate(desktopHostAt("0.18.1-matchy.3", stable("0.18.1-matchy.3")))).toBeNull();
  expect(resolveHostUpdate(desktopHostAt("0.18.1-matchy.9", stable("0.18.1-matchy.10")))).toEqual(
    desktopUpdate("0.18.1-matchy.10"),
  );
  expect(resolveHostUpdate(desktopHostAt("0.18.2-matchy.1", stable("0.18.1-matchy.3")))).toBeNull();
  expect(resolveHostUpdate(desktopHostAt("0.18.1-matchy.2", stable(null)))).toBeNull();
  expect(resolveHostUpdate(desktopHostAt("0.18.1-matchy.2", null))).toBeNull();
});

test("a desktop app is compared with the release of its own channel", () => {
  const releases = { stable: "0.18.1-matchy.10", beta: "0.18.1-matchy.11" };
  const at = (version: string, channel?: string) =>
    resolveHostUpdate(desktopHostAt(version, releases, channel));
  expect(at("0.18.1-matchy.10", "beta")).toEqual(desktopUpdate("0.18.1-matchy.11"));
  expect(at("0.18.1-matchy.9", "beta")).toEqual(desktopUpdate("0.18.1-matchy.11"));
  expect(at("0.18.1-matchy.11", "beta")).toBeNull();
  expect(at("0.18.1-matchy.10", "stable")).toBeNull();
  expect(at("0.18.1-matchy.9", "stable")).toEqual(desktopUpdate("0.18.1-matchy.10"));
  // An app or daemon from before the channel was reported, or a channel this app does not know.
  expect(at("0.18.1-matchy.10")).toBeNull();
  expect(at("0.18.1-matchy.9")).toEqual(desktopUpdate("0.18.1-matchy.10"));
  expect(at("0.18.1-matchy.10", "nightly")).toBeNull();
  expect(
    resolveHostUpdate(desktopHostAt("0.18.1-matchy.9", { ...releases, beta: null }, "beta")),
  ).toBeNull();
});

test("a desktop host is not offered without the flag, offline, or when it is this app's own daemon", () => {
  const upstreamDesktop = { version: "0.18.1", desktopManaged: true, features: {} };
  expect(resolveHostUpdate({ ...desktopHost, serverInfo: upstreamDesktop })).toBeNull();
  expect(
    resolveHostUpdate({ ...desktopHost, serverInfo: { version: "0.18.1", desktopManaged: true } }),
  ).toBeNull();
  expect(resolveHostUpdate({ ...desktopHost, status: "offline" })).toBeNull();
  expect(resolveHostUpdate({ ...desktopHost, isLocalDaemon: true })).toBeNull();
  expect(resolveHostUpdate({ ...desktopHost, serverInfo: null })).toBeNull();
});

test("an npm host is still compared with the npm release only", () => {
  const npmHost = {
    ...desktopHost,
    serverInfo: { version: "0.17.6", features: { daemonSelfUpdate: true } },
  };
  const daemonUpdate = { kind: "daemon", latest: "0.18.1" };
  const npmLatest = (npm: string | null) => ({ ...desktopHost.latestDaemonReleases, npm });
  expect(resolveHostUpdate(npmHost)).toEqual(daemonUpdate);
  expect(resolveHostUpdate({ ...npmHost, desktopReleases: null })).toEqual(daemonUpdate);
  expect(resolveHostUpdate({ ...npmHost, isLocalDaemon: true })).toEqual(daemonUpdate);
  expect(resolveHostUpdate({ ...npmHost, latestDaemonReleases: npmLatest("0.17.6") })).toBeNull();
  expect(resolveHostUpdate({ ...npmHost, latestDaemonReleases: npmLatest(null) })).toBeNull();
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

test("an npm host is compared with the release of the update source it reports", () => {
  const latest = { npm: "0.18.1", forkRelease: "0.18.1-matchy.3" };
  const forkRelease = "https://github.com/matchy233/paseo/releases";
  expect(resolveLatestDaemonVersion(undefined, latest)).toBe("0.18.1");
  expect(resolveLatestDaemonVersion("@getpaseo/cli@latest", latest)).toBe("0.18.1");
  expect(resolveLatestDaemonVersion(`${forkRelease}/latest/download/paseo-cli.tgz`, latest)).toBe(
    "0.18.1-matchy.3",
  );
  expect(
    resolveLatestDaemonVersion(
      `${forkRelease}/download/v0.18.1-matchy.2/getpaseo-cli-0.18.1-matchy.2.tgz`,
      latest,
    ),
  ).toBe("0.18.1-matchy.3");
  expect(
    resolveLatestDaemonVersion(`${forkRelease}/latest/download/paseo-cli.tgz`, {
      ...latest,
      forkRelease: null,
    }),
  ).toBeNull();
});

test("an update source the app cannot read a latest release for offers no update", () => {
  const latest = { npm: "0.18.1", forkRelease: "0.18.1-matchy.3" };
  for (const source of [
    "https://example.com/paseo-cli.tgz",
    "https://github.com/getpaseo/paseo/releases/latest/download/paseo-cli.tgz",
    "https://github.com/matchy233/paseo.git",
    "http://github.com/matchy233/paseo/releases/latest/download/paseo-cli.tgz",
    "git+https://github.com/matchy233/paseo.git",
    "github:matchy233/paseo",
    "file:/opt/paseo-cli.tgz",
  ]) {
    expect(resolveLatestDaemonVersion(source, latest)).toBeNull();
  }
});

test("a host's update targets the latest release of the source it reports", () => {
  const forkSource = "https://github.com/matchy233/paseo/releases/latest/download/paseo-cli.tgz";
  const npmHostAt = (version: string, daemonUpdateSource?: string) => ({
    ...desktopHost,
    serverInfo: { version, features: { daemonSelfUpdate: true }, daemonUpdateSource },
  });
  expect(resolveHostUpdate(npmHostAt("0.17.6"))).toEqual({ kind: "daemon", latest: "0.18.1" });
  expect(resolveHostUpdate(npmHostAt("0.18.1-matchy.2", forkSource))).toEqual({
    kind: "daemon",
    latest: "0.18.1-matchy.3",
  });
  expect(resolveHostUpdate(npmHostAt("0.18.1-matchy.3", forkSource))).toBeNull();
  expect(resolveHostUpdate(npmHostAt("0.17.6", "https://example.com/paseo-cli.tgz"))).toBeNull();
  expect(
    resolveHostUpdate({
      ...desktopHost,
      latestDaemonReleases: { npm: "0.18.1", forkRelease: null },
    }),
  ).toEqual(desktopUpdate("0.18.1-matchy.3"));
});
