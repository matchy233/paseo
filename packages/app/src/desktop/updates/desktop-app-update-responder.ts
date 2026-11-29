import type { DesktopAppUpdatePhase, SessionOutboundMessage } from "@getpaseo/protocol/messages";
import { getDesktopDaemonStatus } from "@/desktop/daemon/desktop-daemon";
import {
  loadDesktopSettings,
  subscribeSavedDesktopReleaseChannel,
} from "@/desktop/settings/desktop-settings";
import {
  checkDesktopAppUpdate,
  installDesktopAppUpdate,
  shouldShowDesktopUpdateSection,
  subscribeDesktopAppUpdateDownloadProgress,
  type DesktopAppUpdateCheckResult,
  type DesktopAppUpdateDownloadProgress,
  type DesktopAppUpdateInstallResult,
  type DesktopReleaseChannel,
} from "@/desktop/updates/desktop-updates";

export interface DesktopAppUpdateAnswer {
  status: "accepted" | "up_to_date" | "failed";
  targetVersion: string | null;
  error: string | null;
}

export interface DesktopAppUpdateReport {
  phase: DesktopAppUpdatePhase;
  percent: number | null;
  error: string | null;
}

export interface DesktopAppUpdateResponderClient {
  subscribeConnectionStatus(listener: (state: { status: string }) => void): () => void;
  getLastServerInfoMessage(): {
    serverId: string;
    features?: { desktopAppUpdate?: boolean };
  } | null;
  registerDesktopAppUpdater(options?: { releaseChannel?: string }): {
    ready: Promise<unknown>;
    subscribe(observer: {
      snapshot(): void;
      update(message: SessionOutboundMessage): void;
      error?(): void;
    }): () => void;
    release(): Promise<void>;
  };
  sendDesktopAppUpdaterExecuteResponse(response: {
    type: "desktop.app_updater.execute.response";
    payload: DesktopAppUpdateAnswer & { requestId: string };
  }): Promise<void>;
  sendDesktopAppUpdaterExecuteProgress(progress: {
    type: "desktop.app_updater.execute.progress";
    payload: DesktopAppUpdateReport & { requestId: string };
  }): Promise<void>;
}

export interface DesktopAppUpdateResponderDeps {
  isDesktopApp(): boolean;
  readLocalDaemonServerId(): Promise<string>;
  sleep(ms: number): Promise<void>;
  readReleaseChannel(): Promise<DesktopReleaseChannel>;
  subscribeSavedReleaseChannel(listener: (channel: DesktopReleaseChannel) => void): () => void;
  check(input: {
    releaseChannel: DesktopReleaseChannel;
    intent: "manual";
  }): Promise<DesktopAppUpdateCheckResult>;
  install(input: { releaseChannel: DesktopReleaseChannel }): Promise<DesktopAppUpdateInstallResult>;
  subscribeDownloadProgress(
    handler: (progress: DesktopAppUpdateDownloadProgress | null) => void,
  ): Promise<() => void>;
}

const defaultDeps: DesktopAppUpdateResponderDeps = {
  isDesktopApp: shouldShowDesktopUpdateSection,
  readLocalDaemonServerId: async () => (await getDesktopDaemonStatus()).serverId,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  readReleaseChannel: async () => (await loadDesktopSettings()).releaseChannel,
  subscribeSavedReleaseChannel: subscribeSavedDesktopReleaseChannel,
  check: checkDesktopAppUpdate,
  install: installDesktopAppUpdate,
  subscribeDownloadProgress: subscribeDesktopAppUpdateDownloadProgress,
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// The asking host hears nothing more once the app quits to install, so every outcome it still
// needs — a download that stalls, an install that refuses — has to be reported before then.
async function installAndReport({
  deps,
  report,
  releaseChannel,
}: {
  deps: Pick<DesktopAppUpdateResponderDeps, "install" | "subscribeDownloadProgress">;
  report(progress: DesktopAppUpdateReport): Promise<void>;
  releaseChannel: DesktopReleaseChannel;
}): Promise<void> {
  let phase: DesktopAppUpdatePhase = "downloading";
  let percent: number | null = null;
  const send = (next: DesktopAppUpdateReport) =>
    void report(next).catch((error: unknown) =>
      console.warn("Could not report desktop app update progress", error),
    );

  send({ phase, percent, error: null });
  let stopFollowing = () => {};
  try {
    stopFollowing = await deps.subscribeDownloadProgress((progress) => {
      if (progress === null) {
        if (phase === "installing") return;
        phase = "installing";
        percent = null;
        send({ phase, percent, error: null });
        return;
      }
      const next = Math.round(progress.percent);
      if (phase !== "downloading" || next === percent) return;
      percent = next;
      send({ phase, percent, error: null });
    });
  } catch (error) {
    console.warn("Could not follow the desktop app update download", error);
  }

  try {
    const installation = await deps.install({ releaseChannel });
    if (installation.installed) return;
    const error = installation.errorMessage ?? installation.message;
    console.warn("Could not install desktop app update", error);
    send({ phase, percent, error });
  } catch (error) {
    console.warn("Could not install desktop app update", error);
    send({ phase, percent, error: describeError(error) });
  } finally {
    stopFollowing();
  }
}

export async function runDesktopAppUpdate({
  deps,
  reply,
  report,
}: {
  deps: Pick<
    DesktopAppUpdateResponderDeps,
    "readReleaseChannel" | "check" | "install" | "subscribeDownloadProgress"
  >;
  reply(answer: DesktopAppUpdateAnswer): Promise<void>;
  report(progress: DesktopAppUpdateReport): Promise<void>;
}): Promise<void> {
  let releaseChannel: DesktopReleaseChannel;
  let result: DesktopAppUpdateCheckResult;
  await report({ phase: "checking", percent: null, error: null });
  try {
    releaseChannel = await deps.readReleaseChannel();
    result = await deps.check({ releaseChannel, intent: "manual" });
  } catch (error) {
    await reply({ status: "failed", targetVersion: null, error: describeError(error) });
    return;
  }

  if (!result.hasUpdate) {
    const error = result.errorMessage || null;
    await reply({ status: error ? "failed" : "up_to_date", targetVersion: null, error });
    return;
  }

  await reply({ status: "accepted", targetVersion: result.latestVersion, error: null });
  await installAndReport({ deps, report, releaseChannel });
}

interface UpdateRun {
  requestIds: string[];
  answer: DesktopAppUpdateAnswer | null;
}

function createUpdateHandler(
  client: DesktopAppUpdateResponderClient,
  deps: DesktopAppUpdateResponderDeps,
): (message: SessionOutboundMessage) => void {
  let inFlight: UpdateRun | null = null;
  const send = (requestId: string, answer: DesktopAppUpdateAnswer) =>
    client.sendDesktopAppUpdaterExecuteResponse({
      type: "desktop.app_updater.execute.response",
      payload: { requestId, ...answer },
    });
  const sendProgress = (requestId: string, progress: DesktopAppUpdateReport) =>
    client.sendDesktopAppUpdaterExecuteProgress({
      type: "desktop.app_updater.execute.progress",
      payload: { requestId, ...progress },
    });
  const warn = (error: unknown) =>
    console.warn("Could not answer desktop app update request", error);

  return (message) => {
    if (message.type !== "desktop.app_updater.execute.request") return;
    const { requestId } = message;
    if (inFlight) {
      // A request that joined late missed the earlier reports, but it still follows the rest.
      inFlight.requestIds.push(requestId);
      if (inFlight.answer) void send(requestId, inFlight.answer).catch(warn);
      return;
    }

    const run: UpdateRun = { requestIds: [requestId], answer: null };
    inFlight = run;
    void runDesktopAppUpdate({
      deps,
      reply: async (answer) => {
        run.answer = answer;
        await Promise.all(run.requestIds.map((id) => send(id, answer)));
      },
      report: async (progress) => {
        await Promise.all(run.requestIds.map((id) => sendProgress(id, progress)));
      },
    })
      .catch(warn)
      .finally(() => {
        inFlight = null;
      });
  };
}

async function retryRegistration(
  registerOnce: () => Promise<boolean>,
  isCurrent: () => boolean,
  sleep: DesktopAppUpdateResponderDeps["sleep"],
): Promise<void> {
  for (let remaining = 3; remaining > 0 && isCurrent(); remaining--) {
    try {
      if (await registerOnce()) return;
    } catch (error) {
      if (remaining === 1 && isCurrent()) {
        console.warn("Could not register desktop app updater", error);
      }
    }
    if (remaining > 1 && isCurrent()) await sleep(500);
  }
}

// Other hosts treat a registration without a channel as Stable.
async function readRegistrationChannel(
  deps: Pick<DesktopAppUpdateResponderDeps, "readReleaseChannel">,
): Promise<DesktopReleaseChannel | undefined> {
  try {
    return await deps.readReleaseChannel();
  } catch (error) {
    console.warn("Could not read the desktop release channel", error);
    return undefined;
  }
}

interface RegistrationAttempt {
  release?: () => void;
}

export function mountDesktopAppUpdateResponder(
  client: DesktopAppUpdateResponderClient,
  overrides?: Partial<DesktopAppUpdateResponderDeps>,
): () => void {
  const deps = { ...defaultDeps, ...overrides };
  if (!deps.isDesktopApp()) return () => {};

  let connected = false;
  let registering: RegistrationAttempt | undefined;
  let unregister: (() => void) | undefined;
  let registeredChannel: DesktopReleaseChannel | undefined;
  const update = createUpdateHandler(client, deps);

  const registerOnce = async (attempt: RegistrationAttempt, serverId: string) => {
    const localServerId = await deps.readLocalDaemonServerId();
    if (registering !== attempt) return true;
    if (!localServerId) return false;
    if (localServerId !== serverId) return true;
    const releaseChannel = await readRegistrationChannel(deps);
    if (registering !== attempt) return true;

    const registration = client.registerDesktopAppUpdater({ releaseChannel });
    let unsubscribe: (() => void) | undefined;
    const release = () => {
      unsubscribe?.();
      void registration
        .release()
        .catch((error) => console.warn("Could not release desktop app updater", error));
    };
    attempt.release = release;
    try {
      unsubscribe = registration.subscribe({
        snapshot: () => {},
        update,
        error: () => {
          if (unregister !== release) return;
          unregister = undefined;
          release();
          startRegistration();
        },
      });
      await registration.ready;
      if (registering === attempt) {
        unregister = release;
        registeredChannel = releaseChannel;
        registering = undefined;
      }
    } catch (error) {
      if (registering === attempt) release();
      throw error;
    } finally {
      attempt.release = undefined;
    }
    return true;
  };

  const startRegistration = () => {
    if (!connected || unregister || registering) return;
    const info = client.getLastServerInfoMessage();
    // COMPAT(desktopAppUpdate): added after v0.18.1-matchy.3, remove gate after 2027-05-28.
    if (info?.features?.desktopAppUpdate !== true) return;

    const attempt: RegistrationAttempt = {};
    registering = attempt;
    const isCurrent = () => registering === attempt;
    void retryRegistration(() => registerOnce(attempt, info.serverId), isCurrent, deps.sleep)
      .catch((error) => console.warn("Could not retry desktop app updater registration", error))
      .finally(() => {
        if (isCurrent()) registering = undefined;
      });
  };

  const cancelRegistration = () => {
    const attempt = registering;
    registering = undefined;
    attempt?.release?.();
  };
  const stop = client.subscribeConnectionStatus(({ status }) => {
    const nextConnected = status === "connected";
    if (connected === nextConnected) return;
    connected = nextConnected;
    if (connected) startRegistration();
    else cancelRegistration();
  });
  const stopFollowingChannel = deps.subscribeSavedReleaseChannel((channel) => {
    if (registering) cancelRegistration();
    else if (unregister && channel !== registeredChannel) {
      unregister();
      unregister = undefined;
    } else return;
    startRegistration();
  });
  return () => {
    stop();
    stopFollowingChannel();
    connected = false;
    cancelRegistration();
    unregister?.();
  };
}
