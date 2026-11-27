import { expect, test } from "vitest";
import { canBatchUpdateDaemon, updateSelectedDaemons } from "./batch-daemon-update";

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
