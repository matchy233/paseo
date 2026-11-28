import { describe, expect, it } from "vitest";
import {
  mountDesktopAppUpdateResponder,
  runDesktopAppUpdate,
  type DesktopAppUpdateResponderClient,
  type DesktopAppUpdateResponderDeps,
} from "./desktop-app-update-responder";

const noUpdate = {
  hasUpdate: false,
  readyToInstall: false,
  downloading: false,
  currentVersion: "0.18.1-matchy.3",
  latestVersion: null,
  body: null,
  date: null,
  errorMessage: null,
};
const available = { ...noUpdate, hasUpdate: true, latestVersion: "0.18.1-matchy.4" };
const accepted = { status: "accepted", targetVersion: available.latestVersion, error: null };
const installed = { installed: true, version: available.latestVersion, message: "Installed" };

function setupUpdate(overrides?: Partial<DesktopAppUpdateResponderDeps>) {
  const calls: unknown[] = [];
  const deps: DesktopAppUpdateResponderDeps = {
    isDesktopApp: () => true,
    readLocalDaemonServerId: async () => "local-daemon",
    readReleaseChannel: async () => "beta",
    check: async (input) => {
      calls.push(input);
      return available;
    },
    install: async (input) => {
      calls.push(input);
      return installed;
    },
    ...overrides,
  };
  return { calls, deps };
}

type ServerInfo = NonNullable<
  ReturnType<DesktopAppUpdateResponderClient["getLastServerInfoMessage"]>
>;

function setupClient(
  info: ServerInfo = { serverId: "local-daemon", features: { desktopAppUpdate: true } },
) {
  type Registration = ReturnType<DesktopAppUpdateResponderClient["registerDesktopAppUpdater"]>;
  type Response = Parameters<
    DesktopAppUpdateResponderClient["sendDesktopAppUpdaterExecuteResponse"]
  >[0];
  const responses: Response[] = [];
  const calls: string[] = [];
  let onStatus:
    | Parameters<DesktopAppUpdateResponderClient["subscribeConnectionStatus"]>[0]
    | undefined;
  let observer: Parameters<Registration["subscribe"]>[0] | undefined;
  const client: DesktopAppUpdateResponderClient = {
    subscribeConnectionStatus: (listener) => {
      onStatus = listener;
      return () => {
        onStatus = undefined;
        calls.push("stop");
      };
    },
    getLastServerInfoMessage: () => info,
    registerDesktopAppUpdater: () => {
      calls.push("register");
      return {
        subscribe: (nextObserver) => {
          observer = nextObserver;
          return () => {
            observer = undefined;
            calls.push("unsubscribe");
          };
        },
        release: async () => {
          calls.push("release");
        },
      };
    },
    sendDesktopAppUpdaterExecuteResponse: async (response) => {
      responses.push(response);
    },
  };
  return {
    calls,
    client,
    responses,
    connected: () => onStatus?.({ status: "connected" }),
    execute: (requestId: string) =>
      observer?.update({ type: "desktop.app_updater.execute.request", requestId }),
  };
}

describe("runDesktopAppUpdate", () => {
  it("checks the configured channel and waits for the accepted reply before it installs", async () => {
    const { calls, deps } = setupUpdate();
    const replying = Promise.withResolvers<void>();
    const replied = Promise.withResolvers<void>();
    const run = runDesktopAppUpdate({
      deps,
      reply: (answer) => {
        calls.push(answer);
        replying.resolve();
        return replied.promise;
      },
    });
    await replying.promise;
    expect(calls).toEqual([{ releaseChannel: "beta", intent: "manual" }, accepted]);
    replied.resolve();
    await run;
    expect(calls).toEqual([
      { releaseChannel: "beta", intent: "manual" },
      accepted,
      { releaseChannel: "beta" },
    ]);
  });

  it.each([
    { name: "up to date", result: noUpdate, status: "up_to_date" },
    {
      name: "failed check result",
      result: { ...noUpdate, errorMessage: "Feed unavailable" },
      status: "failed",
    },
  ])("answers $name without installing", async ({ result, status }) => {
    const { calls, deps } = setupUpdate({ check: async () => result });
    await runDesktopAppUpdate({
      deps,
      reply: async (answer) => {
        calls.push(answer);
      },
    });
    expect(calls).toEqual([{ status, targetVersion: null, error: result.errorMessage }]);
  });

  it.each(["readReleaseChannel", "check"] as const)(
    "reports a thrown %s error without installing",
    async (operation) => {
      const { calls, deps } = setupUpdate({
        [operation]: async () => {
          throw new Error("Could not check the release");
        },
      });
      await runDesktopAppUpdate({
        deps,
        reply: async (answer) => {
          calls.push(answer);
        },
      });
      expect(calls).toEqual([
        { status: "failed", targetVersion: null, error: "Could not check the release" },
      ]);
    },
  );
});

describe("mountDesktopAppUpdateResponder", () => {
  it.each([
    {
      name: "outside the desktop app",
      desktop: false,
      info: { serverId: "local-daemon", features: { desktopAppUpdate: true } },
      expectedLookups: 0,
    },
    {
      name: "without the feature",
      desktop: true,
      info: { serverId: "local-daemon" },
      expectedLookups: 0,
    },
    {
      name: "on a remote daemon",
      desktop: true,
      info: { serverId: "remote-daemon", features: { desktopAppUpdate: true } },
      expectedLookups: 1,
    },
  ])("does not register $name", async ({ desktop, info, expectedLookups }) => {
    const fake = setupClient(info);
    const lookups: string[] = [];
    const lookup = Promise.resolve("local-daemon");
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => desktop,
      readLocalDaemonServerId: () => {
        lookups.push(info.serverId);
        return lookup;
      },
    });
    fake.connected();
    await lookup;
    expect(lookups).toHaveLength(expectedLookups);
    expect(fake.calls).toEqual([]);
    unmount();
  });

  it("registers once across connected events before and after the lookup resolves", async () => {
    const fake = setupClient();
    const lookup = Promise.withResolvers<string>();
    let lookups = 0;
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => true,
      readLocalDaemonServerId: () => {
        lookups++;
        return lookup.promise;
      },
    });
    fake.connected();
    fake.connected();
    expect(lookups).toBe(1);
    lookup.resolve("local-daemon");
    await lookup.promise;
    fake.connected();
    expect(lookups).toBe(1);
    expect(fake.calls).toEqual(["register"]);
    unmount();
    expect(fake.calls).toEqual(["register", "stop", "unsubscribe", "release"]);
  });

  it("ignores an identity lookup that completes after unmount", async () => {
    const fake = setupClient();
    const lookup = Promise.withResolvers<string>();
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => true,
      readLocalDaemonServerId: () => lookup.promise,
    });
    fake.connected();
    unmount();
    lookup.resolve("local-daemon");
    await lookup.promise;
    expect(fake.calls).toEqual(["stop"]);
  });

  it("answers overlapping requests with one check and install", async () => {
    const fake = setupClient();
    const check = Promise.withResolvers<typeof available>();
    const installing = Promise.withResolvers<void>();
    const install = Promise.withResolvers<typeof installed>();
    const lookup = Promise.resolve("local-daemon");
    const calls: string[] = [];
    const { deps } = setupUpdate({
      readLocalDaemonServerId: () => lookup,
      check: () => {
        calls.push("check");
        return check.promise;
      },
      install: () => {
        calls.push("install");
        installing.resolve();
        return install.promise;
      },
    });
    const unmount = mountDesktopAppUpdateResponder(fake.client, deps);
    fake.connected();
    await lookup;

    fake.execute("first");
    fake.execute("second");
    check.resolve(available);
    await installing.promise;
    fake.execute("third");
    expect(fake.responses).toEqual(
      ["first", "second", "third"].map((requestId) => ({
        type: "desktop.app_updater.execute.response",
        payload: { requestId, ...accepted },
      })),
    );
    expect(calls).toEqual(["check", "install"]);
    install.resolve(installed);
    unmount();
  });
});
