export type HostUpdateStage =
  | { kind: "starting" }
  | { kind: "checking" }
  | { kind: "downloading"; percent: number | null }
  | { kind: "installing" }
  | { kind: "restarting" }
  | { kind: "done"; version: string }
  | { kind: "failed" };

export interface HostUpdateProgressEntry {
  serverId: string;
  label: string;
  stage: HostUpdateStage;
}

export function resolveDesktopAppUpdateStage(report: {
  phase: string;
  percent: number | null;
  error: string | null;
}): HostUpdateStage | null {
  if (report.error !== null) return { kind: "failed" };
  switch (report.phase) {
    case "checking":
      return { kind: "checking" };
    case "downloading":
      return { kind: "downloading", percent: report.percent };
    case "installing":
      return { kind: "installing" };
    default:
      return null;
  }
}

export function resolveDaemonUpdateStage(phase: string): HostUpdateStage | null {
  switch (phase) {
    case "starting":
      return { kind: "starting" };
    case "downloading":
      return { kind: "downloading", percent: null };
    case "installing":
      return { kind: "installing" };
    case "complete":
      return { kind: "restarting" };
    default:
      return null;
  }
}

// What the sidebar shows while a batch update runs. The toast that displays it is created once with
// a frozen node, so the lines come from here instead of the hook's own state.
export class HostUpdateProgressStore {
  private entries: readonly HostUpdateProgressEntry[] = [];
  private listeners = new Set<() => void>();

  start(hosts: readonly { serverId: string; label: string }[]): void {
    this.entries = hosts.map(({ serverId, label }) => ({
      serverId,
      label,
      stage: { kind: "starting" } as const,
    }));
    this.publish();
  }

  set(serverId: string, stage: HostUpdateStage): void {
    if (!this.entries.some((entry) => entry.serverId === serverId)) return;
    this.entries = this.entries.map((entry) =>
      entry.serverId === serverId ? { ...entry, stage } : entry,
    );
    this.publish();
  }

  clear(): void {
    this.entries = [];
    this.publish();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): readonly HostUpdateProgressEntry[] => this.entries;

  private publish(): void {
    for (const listener of this.listeners) listener();
  }
}

export const hostUpdateProgressStore = new HostUpdateProgressStore();
