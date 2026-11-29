export interface DesktopAppUpdateResult {
  status: string;
  targetVersion: string | null;
  error: string | null;
}

export type DesktopAppUpdateRefusal = "notRunning" | "upToDate" | "failed";

export interface DesktopAppUpdateProgressReport {
  phase: string;
  percent: number | null;
  error: string | null;
}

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

async function waitForNewVersion(deps: {
  previous: string | null;
  readVersion(): string | null;
  describeFailure(): string | null;
  timeoutMessage: string;
  now(): number;
  sleep(ms: number): Promise<void>;
}): Promise<{ workerVersion: string }> {
  const startedAt = deps.now();
  while (deps.now() - startedAt < DESKTOP_APP_UPDATE_TIMEOUT_MS) {
    const failure = deps.describeFailure();
    if (failure !== null) throw new Error(failure);
    const version = deps.readVersion();
    if (version !== null && version !== deps.previous) return { workerVersion: version };
    await deps.sleep(POLL_INTERVAL_MS);
  }
  throw new Error(deps.timeoutMessage);
}

export async function updateDesktopAppHost(deps: {
  requestUpdate(): Promise<DesktopAppUpdateResult>;
  readVersion(): string | null;
  describeRefusal(refusal: DesktopAppUpdateRefusal, error: string | null): string;
  timeoutMessage: string;
  // Reports from the app that accepted. Without them an install that failed is indistinguishable
  // from one still running: the host simply never comes back on a new version.
  subscribeProgress?(report: (progress: DesktopAppUpdateProgressReport) => void): () => void;
  now?(): number;
  sleep?(ms: number): Promise<void>;
}): Promise<{ workerVersion: string }> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  let failure: string | null = null;
  const unfollow = deps.subscribeProgress?.((progress) => {
    if (progress.error !== null) failure = progress.error;
  });
  try {
    const previous = deps.readVersion();
    const result = await deps.requestUpdate();
    const refusal = resolveDesktopAppUpdateRefusal(result);
    if (refusal !== null) throw new Error(deps.describeRefusal(refusal, result.error));

    return await waitForNewVersion({
      previous,
      readVersion: deps.readVersion,
      describeFailure: () => (failure === null ? null : deps.describeRefusal("failed", failure)),
      timeoutMessage: deps.timeoutMessage,
      now,
      sleep,
    });
  } finally {
    unfollow?.();
  }
}
