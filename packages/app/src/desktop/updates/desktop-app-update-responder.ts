import type { SessionOutboundMessage } from "@getpaseo/protocol/messages";
import { getDesktopDaemonStatus } from "@/desktop/daemon/desktop-daemon";
import { loadDesktopSettings } from "@/desktop/settings/desktop-settings";
import {
  checkDesktopAppUpdate,
  installDesktopAppUpdate,
  shouldShowDesktopUpdateSection,
  type DesktopAppUpdateCheckResult,
  type DesktopAppUpdateInstallResult,
  type DesktopReleaseChannel,
} from "@/desktop/updates/desktop-updates";

export interface DesktopAppUpdateAnswer {
  status: "accepted" | "up_to_date" | "failed";
  targetVersion: string | null;
  error: string | null;
}

export interface DesktopAppUpdateResponderClient {
  subscribeConnectionStatus(listener: (state: { status: string }) => void): () => void;
  getLastServerInfoMessage(): {
    serverId: string;
    features?: { desktopAppUpdate?: boolean };
  } | null;
  registerDesktopAppUpdater(): {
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
}

export interface DesktopAppUpdateResponderDeps {
  isDesktopApp(): boolean;
  readLocalDaemonServerId(): Promise<string>;
  sleep(ms: number): Promise<void>;
  readReleaseChannel(): Promise<DesktopReleaseChannel>;
  check(input: {
    releaseChannel: DesktopReleaseChannel;
    intent: "manual";
  }): Promise<DesktopAppUpdateCheckResult>;
  install(input: { releaseChannel: DesktopReleaseChannel }): Promise<DesktopAppUpdateInstallResult>;
}

const defaultDeps: DesktopAppUpdateResponderDeps = {
  isDesktopApp: shouldShowDesktopUpdateSection,
  readLocalDaemonServerId: async () => (await getDesktopDaemonStatus()).serverId,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  readReleaseChannel: async () => (await loadDesktopSettings()).releaseChannel,
  check: checkDesktopAppUpdate,
  install: installDesktopAppUpdate,
};

export async function runDesktopAppUpdate({
  deps,
  reply,
}: {
  deps: Pick<DesktopAppUpdateResponderDeps, "readReleaseChannel" | "check" | "install">;
  reply(answer: DesktopAppUpdateAnswer): Promise<void>;
}): Promise<void> {
  let releaseChannel: DesktopReleaseChannel;
  let result: DesktopAppUpdateCheckResult;
  try {
    releaseChannel = await deps.readReleaseChannel();
    result = await deps.check({ releaseChannel, intent: "manual" });
  } catch (error) {
    await reply({
      status: "failed",
      targetVersion: null,
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }

  if (!result.hasUpdate) {
    const error = result.errorMessage || null;
    await reply({ status: error ? "failed" : "up_to_date", targetVersion: null, error });
    return;
  }

  await reply({ status: "accepted", targetVersion: result.latestVersion, error: null });
  try {
    const installation = await deps.install({ releaseChannel });
    if (!installation.installed) {
      console.warn(
        "Could not install desktop app update",
        installation.errorMessage ?? installation.message,
      );
    }
  } catch (error) {
    console.warn("Could not install desktop app update", error);
  }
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
  const warn = (error: unknown) =>
    console.warn("Could not answer desktop app update request", error);

  return (message) => {
    if (message.type !== "desktop.app_updater.execute.request") return;
    const { requestId } = message;
    if (inFlight) {
      if (inFlight.answer) void send(requestId, inFlight.answer).catch(warn);
      else inFlight.requestIds.push(requestId);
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
  const update = createUpdateHandler(client, deps);

  const registerOnce = async (attempt: RegistrationAttempt, serverId: string) => {
    const localServerId = await deps.readLocalDaemonServerId();
    if (registering !== attempt) return true;
    if (!localServerId) return false;
    if (localServerId !== serverId) return true;

    const registration = client.registerDesktopAppUpdater();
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
  return () => {
    stop();
    connected = false;
    cancelRegistration();
    unregister?.();
  };
}
