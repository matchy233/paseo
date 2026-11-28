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
    subscribe(observer: {
      snapshot(): void;
      update(message: SessionOutboundMessage): void;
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

export function mountDesktopAppUpdateResponder(
  client: DesktopAppUpdateResponderClient,
  overrides?: Partial<DesktopAppUpdateResponderDeps>,
): () => void {
  const deps = { ...defaultDeps, ...overrides };
  if (!deps.isDesktopApp()) return () => {};

  let disposed = false;
  let registering = false;
  let unregister: (() => void) | undefined;
  const update = createUpdateHandler(client, deps);
  const register = async () => {
    if (disposed || unregister || registering) return;
    const info = client.getLastServerInfoMessage();
    // COMPAT(desktopAppUpdate): added after v0.18.1-matchy.3, remove gate after 2027-05-28.
    if (info?.features?.desktopAppUpdate !== true) return;

    registering = true;
    try {
      const localServerId = await deps.readLocalDaemonServerId();
      if (disposed || localServerId !== info.serverId) return;

      const registration = client.registerDesktopAppUpdater();
      const unsubscribe = registration.subscribe({ snapshot: () => {}, update });
      unregister = () => {
        unsubscribe();
        void registration
          .release()
          .catch((error) => console.warn("Could not release desktop app updater", error));
      };
    } finally {
      registering = false;
    }
  };

  const stop = client.subscribeConnectionStatus(({ status }) => {
    if (status === "connected") {
      void register().catch((error) =>
        console.warn("Could not register desktop app updater", error),
      );
    }
  });
  return () => {
    disposed = true;
    stop();
    unregister?.();
  };
}
