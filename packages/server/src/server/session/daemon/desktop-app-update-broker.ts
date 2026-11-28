import { randomUUID } from "node:crypto";
import type { SessionInboundMessage, SessionOutboundMessage } from "../../messages.js";
import type { SessionDelivery } from "../owned-subscriptions/index.js";

type ExecuteRequest = Extract<
  SessionOutboundMessage,
  { type: "desktop.app_updater.execute.request" }
>;
type ExecuteResponsePayload = Extract<
  SessionInboundMessage,
  { type: "desktop.app_updater.execute.response" }
>["payload"];
type RegisterRequest = Extract<
  SessionInboundMessage,
  { type: "desktop.app_updater.register.request" }
>;
type UpdateRequest = Extract<SessionInboundMessage, { type: "daemon.desktop_app.update.request" }>;

export interface DesktopAppUpdateResult {
  status: string;
  targetVersion: string | null;
  error: string | null;
}

export interface DesktopAppUpdaterClient {
  id: string;
  send(request: ExecuteRequest): void;
}

export class DesktopAppUpdateBroker {
  private readonly clients = new Set<DesktopAppUpdaterClient>();
  private readonly pending = new Map<
    string,
    { client: DesktopAppUpdaterClient; resolve(result: DesktopAppUpdateResult): void }
  >();

  constructor(private readonly createRequestId = () => `desktop_update_${randomUUID()}`) {}

  register(client: DesktopAppUpdaterClient): () => void {
    this.clients.add(client);
    return () => {
      this.clients.delete(client);
      for (const [requestId, pending] of this.pending) {
        if (pending.client !== client) continue;
        this.pending.delete(requestId);
        pending.resolve({
          status: "failed",
          targetVersion: null,
          error: "Paseo Desktop disconnected before answering.",
        });
      }
    };
  }

  async requestUpdate(): Promise<DesktopAppUpdateResult> {
    const client = Array.from(this.clients).at(-1);
    if (!client) return { status: "no_desktop_client", targetVersion: null, error: null };

    const requestId = this.createRequestId();
    return new Promise((resolve) => {
      this.pending.set(requestId, { client, resolve });
      client.send({ type: "desktop.app_updater.execute.request", requestId });
    });
  }

  receiveResponse(
    { requestId, status, targetVersion, error }: ExecuteResponsePayload,
    clientIds: readonly string[],
  ): void {
    const pending = this.pending.get(requestId);
    if (!pending || !clientIds.includes(pending.client.id)) return;
    this.pending.delete(requestId);
    pending.resolve({ status, targetVersion, error });
  }
}

export const desktopAppUpdateBroker = new DesktopAppUpdateBroker();

export function registerDesktopAppUpdater({
  request,
  delivery,
  emit,
  broker = desktopAppUpdateBroker,
}: {
  request: RegisterRequest;
  delivery: Pick<SessionDelivery, "begin">;
  emit(message: SessionOutboundMessage): void;
  broker?: DesktopAppUpdateBroker;
}): void {
  let unregister: (() => void) | undefined;
  const owner = delivery.begin("desktop-app-updater", undefined, () => unregister?.());
  unregister = broker.register({ id: owner.id, send: (message) => owner.emit(message) });
  emit({
    type: "desktop.app_updater.register.response",
    payload: { requestId: request.requestId, subscriptionId: owner.responseId },
  });
}

export async function handleDesktopAppUpdateRequest({
  request,
  emit,
  broker = desktopAppUpdateBroker,
}: {
  request: UpdateRequest;
  emit(message: SessionOutboundMessage): void;
  broker?: DesktopAppUpdateBroker;
}): Promise<void> {
  const result = await broker.requestUpdate();
  emit({
    type: "daemon.desktop_app.update.response",
    payload: { requestId: request.requestId, ...result },
  });
}
