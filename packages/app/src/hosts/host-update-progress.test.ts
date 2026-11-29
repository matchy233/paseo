import { expect, test } from "vitest";
import {
  HostUpdateProgressStore,
  resolveDaemonUpdateStage,
  resolveDesktopAppUpdateStage,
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
  const store = new HostUpdateProgressStore();
  store.start(hosts);
  expect(store.getSnapshot()).toEqual([
    { serverId: "mechrevo", label: "mechrevo", stage: { kind: "starting" } },
    { serverId: "mini", label: "mac mini", stage: { kind: "starting" } },
  ]);
});

test("each host's stage changes on its own and only while the run holds it", () => {
  const store = new HostUpdateProgressStore();
  const seen: number[] = [];
  const unsubscribe = store.subscribe(() => seen.push(store.getSnapshot().length));
  store.start(hosts);
  const started = store.getSnapshot();

  store.set("mini", { kind: "downloading", percent: 7 });
  expect(store.getSnapshot()[1]?.stage).toEqual({ kind: "downloading", percent: 7 });
  expect(store.getSnapshot()[0]).toBe(started[0]);

  store.set("stranger", { kind: "installing" });
  expect(store.getSnapshot()).toHaveLength(2);

  store.clear();
  expect(store.getSnapshot()).toEqual([]);
  unsubscribe();
  store.start(hosts);
  expect(seen).toEqual([2, 2, 0]);
});
