import { describe, expect, it } from "vitest";
import {
  mountDesktopAppUpdateResponder,
  runDesktopAppUpdate,
  type DesktopAppUpdateResponderClient,
  type DesktopAppUpdateResponderDeps,
} from "./desktop-app-update-responder";
import type { DesktopAppUpdateDownloadProgress } from "./desktop-updates";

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
const checking = { phase: "checking", percent: null, error: null };

function download(percent: number): DesktopAppUpdateDownloadProgress {
  return { version: available.latestVersion, percent, transferred: 0, total: 0, bytesPerSecond: 0 };
}

// Registration awaits the identity lookup and the release channel; a macrotask outlasts both.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function record(calls: unknown[]) {
  return async (call: unknown) => {
    calls.push(call);
  };
}

function setupUpdate(overrides?: Partial<DesktopAppUpdateResponderDeps>) {
  const calls: unknown[] = [];
  const deps: DesktopAppUpdateResponderDeps = {
    isDesktopApp: () => true,
    readLocalDaemonServerId: async () => "local-daemon",
    sleep: async () => {},
    readReleaseChannel: async () => "beta",
    subscribeSavedReleaseChannel: () => () => {},
    check: async (input) => {
      calls.push(input);
      return available;
    },
    install: async (input) => {
      calls.push(input);
      return installed;
    },
    subscribeDownloadProgress: async () => () => {},
    ...overrides,
  };
  return { calls, deps };
}

type ServerInfo = NonNullable<
  ReturnType<DesktopAppUpdateResponderClient["getLastServerInfoMessage"]>
>;

function setupClient(
  info: ServerInfo = { serverId: "local-daemon", features: { desktopAppUpdate: true } },
  ready: () => Promise<unknown> = async () => {},
) {
  type Registration = ReturnType<DesktopAppUpdateResponderClient["registerDesktopAppUpdater"]>;
  type Response = Parameters<
    DesktopAppUpdateResponderClient["sendDesktopAppUpdaterExecuteResponse"]
  >[0];
  type Report = Parameters<
    DesktopAppUpdateResponderClient["sendDesktopAppUpdaterExecuteProgress"]
  >[0];
  const responses: Response[] = [];
  const reports: Report[] = [];
  const calls: string[] = [];
  const channels: (string | undefined)[] = [];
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
    registerDesktopAppUpdater: (options) => {
      calls.push("register");
      channels.push(options?.releaseChannel);
      return {
        ready: ready(),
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
    sendDesktopAppUpdaterExecuteProgress: async (report) => {
      reports.push(report);
    },
  };
  return {
    calls,
    channels,
    client,
    reports,
    responses,
    connected: () => onStatus?.({ status: "connected" }),
    disconnected: () => onStatus?.({ status: "disconnected" }),
    registrationError: () => observer?.error?.(),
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
      report: record(calls),
      reply: (answer) => {
        calls.push(answer);
        replying.resolve();
        return replied.promise;
      },
    });
    await replying.promise;
    expect(calls).toEqual([checking, { releaseChannel: "beta", intent: "manual" }, accepted]);
    replied.resolve();
    await run;
    expect(calls).toEqual([
      checking,
      { releaseChannel: "beta", intent: "manual" },
      accepted,
      { phase: "downloading", percent: null, error: null },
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
    await runDesktopAppUpdate({ deps, reply: record(calls), report: record(calls) });
    expect(calls).toEqual([checking, { status, targetVersion: null, error: result.errorMessage }]);
  });

  it.each(["readReleaseChannel", "check"] as const)(
    "reports a thrown %s error without installing",
    async (operation) => {
      const { calls, deps } = setupUpdate({
        [operation]: async () => {
          throw new Error("Could not check the release");
        },
      });
      await runDesktopAppUpdate({ deps, reply: record(calls), report: record(calls) });
      expect(calls.at(-1)).toEqual({
        status: "failed",
        targetVersion: null,
        error: "Could not check the release",
      });
    },
  );
  it("reports each phase it reaches and every change in the download percent", async () => {
    let emit: ((progress: DesktopAppUpdateDownloadProgress | null) => void) | undefined;
    const { calls, deps } = setupUpdate({
      subscribeDownloadProgress: async (handler) => {
        emit = handler;
        return () => calls.push("stopped following the download");
      },
      install: async (input) => {
        calls.push(input);
        emit?.(download(12.4));
        emit?.(download(12.6));
        emit?.(download(12.6));
        emit?.(null);
        emit?.(null);
        return installed;
      },
    });

    await runDesktopAppUpdate({ deps, reply: record(calls), report: record(calls) });

    expect(calls).toEqual([
      checking,
      { releaseChannel: "beta", intent: "manual" },
      accepted,
      { phase: "downloading", percent: null, error: null },
      { releaseChannel: "beta" },
      { phase: "downloading", percent: 12, error: null },
      { phase: "downloading", percent: 13, error: null },
      { phase: "installing", percent: null, error: null },
      "stopped following the download",
    ]);
  });

  it.each([
    {
      name: "an install that could not finish",
      install: async () => ({
        installed: false,
        version: null,
        message: "Update validation timed out.",
      }),
      error: "Update validation timed out.",
    },
    {
      name: "a thrown install error",
      install: async () => {
        throw new Error("Installer is missing");
      },
      error: "Installer is missing",
    },
  ])("ends the run by reporting $name", async ({ install, error }) => {
    const { calls, deps } = setupUpdate({ install });

    await runDesktopAppUpdate({ deps, reply: record(calls), report: record(calls) });

    expect(calls.at(-1)).toEqual({ phase: "downloading", percent: null, error });
  });
});

describe("mountDesktopAppUpdateResponder", () => {
  it.each([
    { name: "an empty identity", firstLookup: async () => "" },
    {
      name: "a failed identity lookup",
      firstLookup: async () => {
        throw new Error("Status unavailable");
      },
    },
  ])("retries after $name while the same connection stays open", async ({ firstLookup }) => {
    const fake = setupClient();
    const retry = Promise.withResolvers<void>();
    const sleeping = Promise.withResolvers<void>();
    const lookedUpAgain = Promise.withResolvers<void>();
    let lookups = 0;
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => true,
      readLocalDaemonServerId: async () => {
        if (++lookups === 1) return firstLookup();
        lookedUpAgain.resolve();
        return "local-daemon";
      },
      sleep: () => {
        sleeping.resolve();
        return retry.promise;
      },
    });
    fake.connected();
    await sleeping.promise;
    fake.connected();
    expect(lookups).toBe(1);
    retry.resolve();
    await lookedUpAgain.promise;
    await settle();
    expect(fake.calls).toEqual(["register"]);
    unmount();
  });

  it("releases a rejected registration and tries again on the same connection", async () => {
    const acknowledged = Promise.withResolvers<void>();
    const first = Promise.withResolvers<void>();
    const sleeping = Promise.withResolvers<void>();
    const retry = Promise.withResolvers<void>();
    let attempts = 0;
    const fake = setupClient(undefined, () => {
      if (++attempts === 1) return first.promise;
      acknowledged.resolve();
      return Promise.resolve();
    });
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => true,
      readLocalDaemonServerId: async () => "local-daemon",
      sleep: () => {
        sleeping.resolve();
        return retry.promise;
      },
    });
    fake.connected();
    await Promise.resolve();
    first.reject(new Error("Registration unavailable"));
    await sleeping.promise;
    expect(fake.calls).toEqual(["register", "unsubscribe", "release"]);
    retry.resolve();
    await acknowledged.promise;
    await Promise.resolve();
    unmount();
    expect(fake.calls).toEqual([
      "register",
      "unsubscribe",
      "release",
      "register",
      "stop",
      "unsubscribe",
      "release",
    ]);
  });

  it("stops after three failed lookups and can try again on a new connection", async () => {
    const fake = setupClient();
    const exhausted = Promise.withResolvers<void>();
    const reconnected = Promise.withResolvers<void>();
    let lookups = 0;
    const sleeps: number[] = [];
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => true,
      readLocalDaemonServerId: async () => {
        lookups++;
        if (lookups === 3) exhausted.resolve();
        if (lookups <= 3) return "";
        reconnected.resolve();
        return "local-daemon";
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    fake.connected();
    await exhausted.promise;
    await Promise.resolve();
    expect(lookups).toBe(3);
    expect(sleeps).toEqual([500, 500]);
    expect(fake.calls).toEqual([]);
    fake.disconnected();
    fake.connected();
    await reconnected.promise;
    await settle();
    expect(fake.calls).toEqual(["register"]);
    unmount();
  });

  it("replaces a confirmed registration when reconnect restoration fails", async () => {
    const fake = setupClient();
    const lookup = Promise.resolve("local-daemon");
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => true,
      readLocalDaemonServerId: () => lookup,
    });
    fake.connected();
    await settle();
    fake.disconnected();
    fake.connected();
    fake.registrationError();
    await settle();
    expect(fake.calls).toEqual(["register", "unsubscribe", "release", "register"]);
    unmount();
  });

  it("releases an unacknowledged registration on unmount", async () => {
    const acknowledgement = Promise.withResolvers<void>();
    const fake = setupClient(undefined, () => acknowledgement.promise);
    const lookup = Promise.resolve("local-daemon");
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => true,
      readLocalDaemonServerId: () => lookup,
    });
    fake.connected();
    await settle();
    unmount();
    acknowledgement.resolve();
    await acknowledgement.promise;
    expect(fake.calls).toEqual(["register", "stop", "unsubscribe", "release"]);
  });

  it.each(["disconnect", "unmount"] as const)("stops a pending retry on %s", async (event) => {
    const fake = setupClient();
    const sleeping = Promise.withResolvers<void>();
    const retry = Promise.withResolvers<void>();
    let lookups = 0;
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => true,
      readLocalDaemonServerId: async () => {
        lookups++;
        return "";
      },
      sleep: () => {
        sleeping.resolve();
        return retry.promise;
      },
    });
    fake.connected();
    await sleeping.promise;
    const cancel = event === "disconnect" ? fake.disconnected : unmount;
    cancel();
    retry.resolve();
    await retry.promise;
    expect(lookups).toBe(1);
    if (event === "disconnect") unmount();
    expect(fake.calls).toEqual(["stop"]);
  });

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
    await settle();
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
    let emit: ((progress: DesktopAppUpdateDownloadProgress | null) => void) | undefined;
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
      subscribeDownloadProgress: async (handler) => {
        emit = handler;
        return () => {};
      },
    });
    const unmount = mountDesktopAppUpdateResponder(fake.client, deps);
    fake.connected();
    await settle();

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
    emit?.(download(30));
    // Every request that joined follows the download, including the one that joined last.
    expect(fake.reports.slice(-3)).toEqual(
      ["first", "second", "third"].map((requestId) => ({
        type: "desktop.app_updater.execute.progress",
        payload: { requestId, phase: "downloading", percent: 30, error: null },
      })),
    );
    install.resolve(installed);
    unmount();
  });
});

describe("mountDesktopAppUpdateResponder release channel", () => {
  function mountOnChannel(
    readReleaseChannel: DesktopAppUpdateResponderDeps["readReleaseChannel"],
    ready?: () => Promise<unknown>,
  ) {
    const fake = setupClient(undefined, ready);
    let save: ((channel: "stable" | "beta") => void) | undefined;
    const unmount = mountDesktopAppUpdateResponder(fake.client, {
      isDesktopApp: () => true,
      readLocalDaemonServerId: async () => "local-daemon",
      readReleaseChannel,
      subscribeSavedReleaseChannel: (listener) => {
        save = listener;
        return () => {
          save = undefined;
        };
      },
    });
    return { fake, unmount, save: (channel: "stable" | "beta") => save?.(channel) };
  }

  it("registers with the saved release channel", async () => {
    const { fake, unmount } = mountOnChannel(async () => "beta");
    fake.connected();
    await settle();
    expect(fake.channels).toEqual(["beta"]);
    unmount();
  });

  it("registers without a channel when the settings cannot be read", async () => {
    const { fake, unmount } = mountOnChannel(async () => {
      throw new Error("Settings unavailable");
    });
    fake.connected();
    await settle();
    expect(fake.calls).toEqual(["register"]);
    expect(fake.channels).toEqual([undefined]);
    unmount();
  });

  it("re-registers when the saved channel changes and not when it stays", async () => {
    let channel: "stable" | "beta" = "stable";
    const { fake, save, unmount } = mountOnChannel(async () => channel);
    fake.connected();
    await settle();
    save("stable");
    await settle();
    expect(fake.calls).toEqual(["register"]);

    channel = "beta";
    save("beta");
    await settle();
    expect(fake.calls).toEqual(["register", "unsubscribe", "release", "register"]);
    expect(fake.channels).toEqual(["stable", "beta"]);
    unmount();
  });

  it("restarts a registration that is still waiting when the channel is saved", async () => {
    let channel: "stable" | "beta" = "stable";
    const first = Promise.withResolvers<void>();
    let attempts = 0;
    const { fake, save, unmount } = mountOnChannel(
      async () => channel,
      () => (++attempts === 1 ? first.promise : Promise.resolve()),
    );
    fake.connected();
    await settle();
    channel = "beta";
    save("beta");
    first.resolve();
    await settle();
    expect(fake.calls).toEqual(["register", "unsubscribe", "release", "register"]);
    expect(fake.channels).toEqual(["stable", "beta"]);
    unmount();
  });

  it("ignores saves while disconnected and after unmount", async () => {
    const { fake, save, unmount } = mountOnChannel(async () => "beta");
    save("beta");
    await settle();
    fake.connected();
    await settle();
    unmount();
    save("stable");
    await settle();
    expect(fake.calls).toEqual(["register", "stop", "unsubscribe", "release"]);
  });
});
