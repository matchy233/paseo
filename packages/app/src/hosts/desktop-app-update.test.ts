import { expect, test } from "vitest";
import {
  DESKTOP_APP_UPDATE_TIMEOUT_MS,
  type DesktopAppUpdateProgressReport,
  type DesktopAppUpdateResult,
  resolveDesktopAppUpdateRefusal,
  updateDesktopAppHost,
} from "./desktop-app-update";

function result(status: string, error: string | null = null): DesktopAppUpdateResult {
  return { status, targetVersion: status === "accepted" ? "0.18.1-matchy.3" : null, error };
}

function fakeHost(readings: (string | null)[], answer: DesktopAppUpdateResult) {
  // Not 0: a clock that starts at the epoch hides arithmetic on the deadline.
  let clock = 1_764_000_000_000;
  let reads = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    reads: () => reads,
    deps: {
      requestUpdate: () => Promise.resolve(answer),
      readVersion: () => {
        const value = readings[Math.min(reads, readings.length - 1)] ?? null;
        reads += 1;
        return value;
      },
      describeRefusal: (refusal: string, error: string | null) => `${refusal}:${error ?? "-"}`,
      timeoutMessage: "did not come back",
      now: () => clock,
      sleep: (ms: number) => {
        sleeps.push(ms);
        clock += ms;
        return Promise.resolve();
      },
    },
  };
}

test("each daemon answer maps to a refusal, and only accepted goes ahead", () => {
  expect(resolveDesktopAppUpdateRefusal(result("accepted"))).toBeNull();
  expect(resolveDesktopAppUpdateRefusal(result("no_desktop_client"))).toBe("notRunning");
  expect(resolveDesktopAppUpdateRefusal(result("up_to_date"))).toBe("upToDate");
  expect(resolveDesktopAppUpdateRefusal(result("failed", "boom"))).toBe("failed");
  expect(resolveDesktopAppUpdateRefusal(result("installing_later"))).toBe("failed");
});

test("a refusal rejects with the described message and never waits for the host", async () => {
  const host = fakeHost(["0.18.1-matchy.2"], result("failed", "check threw"));
  await expect(updateDesktopAppHost(host.deps)).rejects.toThrow("failed:check threw");
  const notRunning = fakeHost(["0.18.1-matchy.2"], result("no_desktop_client"));
  await expect(updateDesktopAppHost(notRunning.deps)).rejects.toThrow("notRunning:-");
  expect(host.sleeps).toEqual([]);
  expect(notRunning.sleeps).toEqual([]);
});

test("an accepted update resolves with the first new version, ignoring the time the host is away", async () => {
  const host = fakeHost(
    ["0.18.1-matchy.2", "0.18.1-matchy.2", null, null, "0.18.1-matchy.3"],
    result("accepted"),
  );
  await expect(updateDesktopAppHost(host.deps)).resolves.toEqual({
    workerVersion: "0.18.1-matchy.3",
  });
  expect(host.sleeps).toEqual([1000, 1000, 1000]);
});

test("an accepted update that never comes back on a new version times out", async () => {
  const host = fakeHost(["0.18.1-matchy.2"], result("accepted"));
  await expect(updateDesktopAppHost(host.deps)).rejects.toThrow("did not come back");
  expect(host.sleeps.reduce((sum, ms) => sum + ms, 0)).toBe(DESKTOP_APP_UPDATE_TIMEOUT_MS);
});

// The host that asks for the update follows the reports of the app installing it.
function followedHost(
  readings: (string | null)[],
  reportOnSleep: (sleeps: number) => DesktopAppUpdateProgressReport | null,
) {
  const host = fakeHost(readings, result("accepted"));
  let report: ((progress: DesktopAppUpdateProgressReport) => void) | null = null;
  const events: string[] = [];
  return {
    events,
    deps: {
      ...host.deps,
      subscribeProgress: (handler: (progress: DesktopAppUpdateProgressReport) => void) => {
        report = handler;
        return () => events.push("unfollowed");
      },
      sleep: (ms: number) => {
        void host.deps.sleep(ms);
        const progress = reportOnSleep(host.sleeps.length);
        if (progress !== null) {
          events.push(`${progress.phase}:${progress.percent ?? "-"}:${progress.error ?? "-"}`);
          report?.(progress);
        }
        return Promise.resolve();
      },
    },
  };
}

test("a report carrying an error ends the wait with that error", async () => {
  const host = followedHost(["0.18.1-matchy.2"], (sleeps) =>
    sleeps === 2 ? { phase: "downloading", percent: 40, error: "No space left on device" } : null,
  );

  await expect(updateDesktopAppHost(host.deps)).rejects.toThrow("failed:No space left on device");
  expect(host.events).toEqual(["downloading:40:No space left on device", "unfollowed"]);
});

test("reports without an error keep the wait going and stop being followed at the end", async () => {
  const host = followedHost(["0.18.1-matchy.2", "0.18.1-matchy.2", "0.18.1-matchy.3"], (sleeps) =>
    sleeps === 1 ? { phase: "installing", percent: null, error: null } : null,
  );

  await expect(updateDesktopAppHost(host.deps)).resolves.toEqual({
    workerVersion: "0.18.1-matchy.3",
  });
  expect(host.events).toEqual(["installing:-:-", "unfollowed"]);
});
