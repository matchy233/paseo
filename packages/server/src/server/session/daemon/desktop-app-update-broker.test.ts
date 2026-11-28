import { describe, expect, it } from "vitest";
import {
  DesktopAppUpdateBroker,
  type DesktopAppUpdaterClient,
} from "./desktop-app-update-broker.js";

const noClient = { status: "no_desktop_client", targetVersion: null, error: null };
const accepted = { status: "accepted", targetVersion: "0.18.1-matchy.4", error: null };

function register(broker: DesktopAppUpdateBroker, id: string) {
  const requests: Parameters<DesktopAppUpdaterClient["send"]>[0][] = [];
  const unregister = broker.register({ id, send: (request) => requests.push(request) });
  return { requests, unregister };
}

describe("DesktopAppUpdateBroker", () => {
  it("reports that no desktop app is registered", async () => {
    await expect(new DesktopAppUpdateBroker().requestUpdate()).resolves.toEqual(noClient);
  });

  it("sends to the newest registration and accepts only its matching answer", async () => {
    const broker = new DesktopAppUpdateBroker(() => "update");
    const older = register(broker, "older");
    const newer = register(broker, "newer");
    const result = broker.requestUpdate();

    expect(older.requests).toEqual([]);
    expect(newer.requests).toEqual([
      { type: "desktop.app_updater.execute.request", requestId: "update" },
    ]);
    const wrongAnswer = { status: "up_to_date", targetVersion: null, error: null };
    broker.receiveResponse({ requestId: "update", ...wrongAnswer }, ["older"]);
    broker.receiveResponse({ requestId: "unrelated", ...wrongAnswer }, ["newer"]);
    broker.receiveResponse({ requestId: "update", ...accepted }, ["newer"]);
    await expect(result).resolves.toEqual(accepted);
  });

  it("fails pending updates on disconnect and uses the remaining registration", async () => {
    let sequence = 0;
    const broker = new DesktopAppUpdateBroker(() => String(++sequence));
    const older = register(broker, "older");
    const newer = register(broker, "newer");
    const pending = broker.requestUpdate();
    newer.unregister();
    await expect(pending).resolves.toEqual({
      status: "failed",
      targetVersion: null,
      error: "Paseo Desktop disconnected before answering.",
    });

    const next = broker.requestUpdate();
    expect(older.requests).toEqual([
      { type: "desktop.app_updater.execute.request", requestId: "2" },
    ]);
    broker.receiveResponse({ requestId: "2", ...accepted }, ["older"]);
    await expect(next).resolves.toEqual(accepted);
    older.unregister();
    await expect(broker.requestUpdate()).resolves.toEqual(noClient);
  });
});
