export interface DesktopAppUpdateResult {
  status: string;
  targetVersion: string | null;
  error: string | null;
}

export type DesktopAppUpdateRefusal = "notRunning" | "upToDate" | "failed";

// Same wait as observeReplacement in daemon-lifecycle.ts.
export const DESKTOP_APP_UPDATE_TIMEOUT_MS = 600_000;
const POLL_INTERVAL_MS = 1000;

export function resolveDesktopAppUpdateRefusal(
  result: DesktopAppUpdateResult,
): DesktopAppUpdateRefusal | null {
  switch (result.status) {
    case "accepted":
      return null;
    case "no_desktop_client":
      return "notRunning";
    case "up_to_date":
      return "upToDate";
    default:
      return "failed";
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// A failure after the remote app accepted is not reported back; the host just never returns on a new version.
export async function updateDesktopAppHost(deps: {
  requestUpdate(): Promise<DesktopAppUpdateResult>;
  readVersion(): string | null;
  describeRefusal(refusal: DesktopAppUpdateRefusal, error: string | null): string;
  timeoutMessage: string;
  now?(): number;
  sleep?(ms: number): Promise<void>;
}): Promise<{ workerVersion: string }> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const previous = deps.readVersion();
  const result = await deps.requestUpdate();
  const refusal = resolveDesktopAppUpdateRefusal(result);
  if (refusal !== null) throw new Error(deps.describeRefusal(refusal, result.error));

  const startedAt = now();
  while (now() - startedAt < DESKTOP_APP_UPDATE_TIMEOUT_MS) {
    const version = deps.readVersion();
    if (version !== null && version !== previous) return { workerVersion: version };
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(deps.timeoutMessage);
}
