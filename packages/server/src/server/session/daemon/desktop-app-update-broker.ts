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
type ExecuteProgressPayload = Extract<
  SessionInboundMessage,
  { type: "desktop.app_updater.execute.progress" }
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

export interface DesktopAppUpdateProgress {
  phase: string;
  percent: number | null;
  error: string | null;
}

export type DesktopAppUpdateEvent =
  | { kind: "answer"; result: DesktopAppUpdateResult }
  | { kind: "progress"; report: DesktopAppUpdateProgress };

export interface DesktopAppUpdateRun {
  /** The next thing to tell the host that asked, or null once nothing more can arrive. */
  next(): Promise<DesktopAppUpdateEvent | null>;
}

export interface DesktopAppUpdaterClient {
  id: string;
  releaseChannel?: string;
  send(request: ExecuteRequest): void;
}

// The one answer an update continues after: the app took it and is installing.
const ACCEPTED = "accepted";

interface PendingUpdate {
  requestId: string;
  client: DesktopAppUpdaterClient;
  events: DesktopAppUpdateEvent[];
  // One consumer per run: the request that asked for the update reads it to completion.
  wake: (() => void) | null;
  answered: boolean;
  ended: boolean;
}

function answeredRun(result: DesktopAppUpdateResult): DesktopAppUpdateRun {
  const events: (DesktopAppUpdateEvent | null)[] = [{ kind: "answer", result }];
  return { next: () => Promise.resolve(events.shift() ?? null) };
}

export class DesktopAppUpdateBroker {
  private readonly clients = new Set<DesktopAppUpdaterClient>();
  private readonly pending = new Map<string, PendingUpdate>();
  private readonly registrationListeners = new Set<() => void>();

  constructor(private readonly createRequestId = () => `desktop_update_${randomUUID()}`) {}

  register(client: DesktopAppUpdaterClient): () => void {
    this.clients.add(client);
    this.notifyRegistrationsChange();
    return () => {
      this.clients.delete(client);
      this.notifyRegistrationsChange();
      for (const pending of this.pending.values()) {
        if (pending.client !== client) continue;
        // Installing quits the app, so a disconnect after its answer is how a run usually ends.
        if (!pending.answered) {
          this.publish(pending, {
            kind: "answer",
            result: {
              status: "failed",
              targetVersion: null,
              error: "Paseo Desktop disconnected before answering.",
            },
          });
        }
        this.end(pending);
      }
    };
  }

  onRegistrationsChange(listener: () => void): () => void {
    this.registrationListeners.add(listener);
    return () => this.registrationListeners.delete(listener);
  }

  releaseChannel(): string | undefined {
    return this.target()?.releaseChannel;
  }

  requestUpdate(): DesktopAppUpdateRun {
    const client = this.target();
    if (!client) {
      return answeredRun({ status: "no_desktop_client", targetVersion: null, error: null });
    }

    const requestId = this.createRequestId();
    const pending: PendingUpdate = {
      requestId,
      client,
      events: [],
      wake: null,
      answered: false,
      ended: false,
    };
    this.pending.set(requestId, pending);
    client.send({ type: "desktop.app_updater.execute.request", requestId });
    return { next: () => this.nextEvent(pending) };
  }

  receiveResponse(
    { requestId, status, targetVersion, error }: ExecuteResponsePayload,
    clientIds: readonly string[],
  ): void {
    const pending = this.find(requestId, clientIds);
    if (!pending || pending.answered) return;
    pending.answered = true;
    this.publish(pending, { kind: "answer", result: { status, targetVersion, error } });
    if (status !== ACCEPTED) this.end(pending);
  }

  receiveProgress(
    { requestId, phase, percent, error }: ExecuteProgressPayload,
    clientIds: readonly string[],
  ): void {
    const pending = this.find(requestId, clientIds);
    if (!pending) return;
    this.publish(pending, { kind: "progress", report: { phase, percent, error } });
    if (error !== null) this.end(pending);
  }

  // The newest registration is the app an update goes to.
  private target(): DesktopAppUpdaterClient | undefined {
    return Array.from(this.clients).at(-1);
  }

  private notifyRegistrationsChange(): void {
    for (const listener of this.registrationListeners) listener();
  }

  private find(requestId: string, clientIds: readonly string[]): PendingUpdate | undefined {
    const pending = this.pending.get(requestId);
    return pending && clientIds.includes(pending.client.id) ? pending : undefined;
  }

  private publish(pending: PendingUpdate, event: DesktopAppUpdateEvent): void {
    pending.events.push(event);
    this.wake(pending);
  }

  private end(pending: PendingUpdate): void {
    pending.ended = true;
    this.pending.delete(pending.requestId);
    this.wake(pending);
  }

  private wake(pending: PendingUpdate): void {
    const wake = pending.wake;
    pending.wake = null;
    wake?.();
  }

  private async nextEvent(pending: PendingUpdate): Promise<DesktopAppUpdateEvent | null> {
    for (;;) {
      const event = pending.events.shift();
      if (event) return event;
      if (pending.ended) return null;
      await new Promise<void>((resolve) => {
        pending.wake = resolve;
      });
    }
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
  unregister = broker.register({
    id: owner.id,
    releaseChannel: request.releaseChannel,
    send: (message) => owner.emit(message),
  });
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
  const run = broker.requestUpdate();
  // Emitting from this loop keeps each message inside the request that owns it. A callback the
  // broker called instead would run inside the updating app's request, and delivery routes a
  // reply to the connection whose request is on the stack.
  for (let event = await run.next(); event !== null; event = await run.next()) {
    emit(
      event.kind === "answer"
        ? {
            type: "daemon.desktop_app.update.response",
            payload: { requestId: request.requestId, ...event.result },
          }
        : {
            type: "daemon.desktop_app.update.progress",
            payload: { requestId: request.requestId, ...event.report },
          },
    );
  }
}
