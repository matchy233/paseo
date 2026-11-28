import { expect, test } from "vitest";
import {
  canBatchUpdateDaemon,
  isDaemonBehind,
  shouldOfferDaemonUpdate,
  updateSelectedDaemons,
} from "./batch-daemon-update";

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
