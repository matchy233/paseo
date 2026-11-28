import { expect, test } from "vitest";
import { DaemonClient } from "../test-utils/daemon-client.js";
import { createTestPaseoDaemon } from "../test-utils/paseo-daemon.js";

const noClient = { status: "no_desktop_client", targetVersion: null, error: null };

test("a desktop-managed daemon routes updates to its registered desktop app", async () => {
  const daemon = await createTestPaseoDaemon({ desktopManaged: true });
  const url = `ws://127.0.0.1:${daemon.port}/ws`;
  const requester = new DaemonClient({ url, clientType: "cli" });
  const app = new DaemonClient({ url, clientType: "browser" });

  try {
    await requester.connect();
    expect(requester.getLastServerInfoMessage()?.features?.desktopAppUpdate).toBe(true);
    await expect(requester.requestDesktopAppUpdate()).resolves.toMatchObject(noClient);

    await app.connect();
    const registration = app.registerDesktopAppUpdater();
    const accepted = { status: "accepted", targetVersion: "0.18.1-matchy.4", error: null };
    registration.subscribe({
      snapshot: () => {},
      update: (message) => {
        if (message.type !== "desktop.app_updater.execute.request") return;
        void app.sendDesktopAppUpdaterExecuteResponse({
          type: "desktop.app_updater.execute.response",
          payload: { requestId: message.requestId, ...accepted },
        });
      },
    });
    await registration.ready;
    await expect(requester.requestDesktopAppUpdate()).resolves.toMatchObject(accepted);

    await app.close();
    await expect.poll(() => requester.requestDesktopAppUpdate()).toMatchObject(noClient);
  } finally {
    await Promise.all([app.close(), requester.close()]);
    await daemon.close();
  }
});

test("a daemon outside desktop management does not advertise desktop app updates", async () => {
  const daemon = await createTestPaseoDaemon();
  const client = new DaemonClient({ url: `ws://127.0.0.1:${daemon.port}/ws`, clientType: "cli" });
  try {
    await client.connect();
    expect(client.getLastServerInfoMessage()?.features?.desktopAppUpdate).toBe(false);
  } finally {
    await client.close();
    await daemon.close();
  }
});
