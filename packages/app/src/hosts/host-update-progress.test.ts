import { expect, test } from "vitest";
import {
  clearHostUpdateProgress,
  hostUpdateProgress,
  resolveDaemonUpdateStage,
  resolveDesktopAppUpdateStage,
  setHostUpdateStage,
  startHostUpdateProgress,
} from "./host-update-progress";

const hosts = [
  { serverId: "mechrevo", label: "mechrevo" },
  { serverId: "mini", label: "mac mini" },
];

test("a desktop app's report becomes the stage the host shows", () => {
  expect(resolveDesktopAppUpdateStage({ phase: "checking", percent: null, error: null })).toEqual({
    kind: "checking",
  });
  expect(
    resolveDesktopAppUpdateStage({ phase: "downloading", percent: null, error: null }),
  ).toEqual({ kind: "downloading", percent: null });
  expect(resolveDesktopAppUpdateStage({ phase: "downloading", percent: 42, error: null })).toEqual({
    kind: "downloading",
    percent: 42,
  });
  expect(resolveDesktopAppUpdateStage({ phase: "installing", percent: null, error: null })).toEqual(
    {
      kind: "installing",
    },
  );
  expect(
    resolveDesktopAppUpdateStage({ phase: "downloading", percent: 42, error: "disk full" }),
  ).toEqual({ kind: "failed" });
  expect(
    resolveDesktopAppUpdateStage({ phase: "polishing", percent: null, error: null }),
  ).toBeNull();
});

test("a daemon's update phase becomes the stage the host shows", () => {
  expect(resolveDaemonUpdateStage("starting")).toEqual({ kind: "starting" });
  expect(resolveDaemonUpdateStage("downloading")).toEqual({ kind: "downloading", percent: null });
  expect(resolveDaemonUpdateStage("installing")).toEqual({ kind: "installing" });
  expect(resolveDaemonUpdateStage("complete")).toEqual({ kind: "restarting" });
  expect(resolveDaemonUpdateStage("polishing")).toBeNull();
});

test("a run starts every host at the beginning and keeps the order it was given", () => {
  startHostUpdateProgress(hosts);
  expect(hostUpdateProgress.getState()).toEqual([
    { serverId: "mechrevo", label: "mechrevo", stage: { kind: "starting" } },
    { serverId: "mini", label: "mac mini", stage: { kind: "starting" } },
  ]);
});

test("each host's stage changes on its own and only while the run holds it", () => {
  const seen: number[] = [];
  const unsubscribe = hostUpdateProgress.subscribe((entries) => seen.push(entries.length));
  startHostUpdateProgress(hosts);
  const started = hostUpdateProgress.getState();

  setHostUpdateStage("mini", { kind: "downloading", percent: 7 });
  expect(hostUpdateProgress.getState()[1]?.stage).toEqual({ kind: "downloading", percent: 7 });
  expect(hostUpdateProgress.getState()[0]).toBe(started[0]);

  setHostUpdateStage("stranger", { kind: "installing" });
  expect(hostUpdateProgress.getState()).toHaveLength(2);

  clearHostUpdateProgress();
  expect(hostUpdateProgress.getState()).toEqual([]);
  unsubscribe();
  startHostUpdateProgress(hosts);
  expect(seen).toEqual([2, 2, 0]);
});
