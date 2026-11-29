import { describe, expect, it } from "vitest";
import {
  DesktopAppUpdateBroker,
  type DesktopAppUpdaterClient,
  type DesktopAppUpdateRun,
} from "./desktop-app-update-broker.js";

const noClient = { status: "no_desktop_client", targetVersion: null, error: null };
const accepted = { status: "accepted", targetVersion: "0.18.1-matchy.4", error: null };
const upToDate = { status: "up_to_date", targetVersion: null, error: null };

function register(broker: DesktopAppUpdateBroker, id: string, releaseChannel?: string) {
  const requests: Parameters<DesktopAppUpdaterClient["send"]>[0][] = [];
  const unregister = broker.register({
    id,
    releaseChannel,
    send: (request) => requests.push(request),
  });
  return { requests, unregister };
}

function answer(result: typeof accepted) {
  return { kind: "answer", result };
}

function progress(report: { phase: string; percent: number | null; error: string | null }) {
  return { kind: "progress", report };
}

async function remaining(run: DesktopAppUpdateRun) {
  const events = [];
  for (let event = await run.next(); event !== null; event = await run.next()) events.push(event);
  return events;
}

describe("DesktopAppUpdateBroker", () => {
  it("reports that no desktop app is registered and has nothing to follow up with", async () => {
    const run = new DesktopAppUpdateBroker().requestUpdate();
    await expect(remaining(run)).resolves.toEqual([answer(noClient)]);
  });

  it("sends to the newest registration and accepts only its matching answer", async () => {
    const broker = new DesktopAppUpdateBroker(() => "update");
    const older = register(broker, "older");
    const newer = register(broker, "newer");
    const run = broker.requestUpdate();

    expect(older.requests).toEqual([]);
    expect(newer.requests).toEqual([
      { type: "desktop.app_updater.execute.request", requestId: "update" },
    ]);
    broker.receiveResponse({ requestId: "update", ...upToDate }, ["older"]);
    broker.receiveResponse({ requestId: "unrelated", ...upToDate }, ["newer"]);
    broker.receiveResponse({ requestId: "update", ...accepted }, ["newer"]);
    await expect(run.next()).resolves.toEqual(answer(accepted));
  });

  it("ends the run when the app refuses the update", async () => {
    const broker = new DesktopAppUpdateBroker(() => "update");
    register(broker, "desktop");
    const run = broker.requestUpdate();

    broker.receiveResponse({ requestId: "update", ...upToDate }, ["desktop"]);
    await expect(remaining(run)).resolves.toEqual([answer(upToDate)]);
  });

  it("reports the app's progress after it accepted, and stops at the report that failed", async () => {
    const broker = new DesktopAppUpdateBroker(() => "update");
    const desktop = register(broker, "desktop");
    const run = broker.requestUpdate();

    broker.receiveProgress({ requestId: "update", phase: "checking", percent: null, error: null }, [
      "desktop",
    ]);
    broker.receiveResponse({ requestId: "update", ...accepted }, ["desktop"]);
    broker.receiveProgress(
      { requestId: "update", phase: "downloading", percent: 42, error: null },
      ["desktop"],
    );
    // Progress from a client that no longer owns the subscription is not this update's.
    broker.receiveProgress(
      { requestId: "update", phase: "downloading", percent: 99, error: null },
      ["other"],
    );
    broker.receiveProgress(
      { requestId: "update", phase: "downloading", percent: 42, error: "disk full" },
      ["desktop"],
    );
    // Nothing more is forwarded once the failing report ended the run.
    broker.receiveProgress(
      { requestId: "update", phase: "installing", percent: null, error: null },
      ["desktop"],
    );

    await expect(remaining(run)).resolves.toEqual([
      progress({ phase: "checking", percent: null, error: null }),
      answer(accepted),
      progress({ phase: "downloading", percent: 42, error: null }),
      progress({ phase: "downloading", percent: 42, error: "disk full" }),
    ]);
    // The ended run frees its slot for the next update.
    broker.requestUpdate();
    expect(desktop.requests).toHaveLength(2);
  });

  it("ends an accepted run when the app quits to install without claiming it failed", async () => {
    const broker = new DesktopAppUpdateBroker(() => "update");
    const desktop = register(broker, "desktop");
    const run = broker.requestUpdate();

    broker.receiveResponse({ requestId: "update", ...accepted }, ["desktop"]);
    broker.receiveProgress(
      { requestId: "update", phase: "installing", percent: null, error: null },
      ["desktop"],
    );
    desktop.unregister();

    await expect(remaining(run)).resolves.toEqual([
      answer(accepted),
      progress({ phase: "installing", percent: null, error: null }),
    ]);
  });

  it("fails pending updates on disconnect and uses the remaining registration", async () => {
    let sequence = 0;
    const broker = new DesktopAppUpdateBroker(() => String(++sequence));
    const older = register(broker, "older");
    const newer = register(broker, "newer");
    const pending = broker.requestUpdate();
    newer.unregister();
    await expect(remaining(pending)).resolves.toEqual([
      answer({
        status: "failed",
        targetVersion: null,
        error: "Paseo Desktop disconnected before answering.",
      }),
    ]);

    const next = broker.requestUpdate();
    expect(older.requests).toEqual([
      { type: "desktop.app_updater.execute.request", requestId: "2" },
    ]);
    broker.receiveResponse({ requestId: "2", ...accepted }, ["older"]);
    await expect(next.next()).resolves.toEqual(answer(accepted));
    older.unregister();
    await expect(remaining(broker.requestUpdate())).resolves.toEqual([answer(noClient)]);
  });

  it("reports the release channel of the app an update would go to", () => {
    const broker = new DesktopAppUpdateBroker();
    expect(broker.releaseChannel()).toBeUndefined();

    const stable = register(broker, "stable", "stable");
    const beta = register(broker, "beta", "beta");
    expect(broker.releaseChannel()).toBe("beta");

    beta.unregister();
    expect(broker.releaseChannel()).toBe("stable");
    stable.unregister();
    register(broker, "old-app");
    expect(broker.releaseChannel()).toBeUndefined();
  });

  it("tells listeners when the registered apps change, until they stop listening", () => {
    const broker = new DesktopAppUpdateBroker();
    const seen: (string | undefined)[] = [];
    const stop = broker.onRegistrationsChange(() => seen.push(broker.releaseChannel()));

    const beta = register(broker, "beta", "beta");
    beta.unregister();
    stop();
    register(broker, "stable", "stable");

    expect(seen).toEqual(["beta", undefined]);
  });
});
