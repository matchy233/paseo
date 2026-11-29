import { createStore } from "zustand/vanilla";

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
export const hostUpdateProgress = createStore<readonly HostUpdateProgressEntry[]>(() => []);

export function startHostUpdateProgress(
  hosts: readonly { serverId: string; label: string }[],
): void {
  hostUpdateProgress.setState(
    hosts.map(({ serverId, label }) => ({ serverId, label, stage: { kind: "starting" } as const })),
    true,
  );
}

export function setHostUpdateStage(serverId: string, stage: HostUpdateStage): void {
  hostUpdateProgress.setState(
    (entries) =>
      entries.some((entry) => entry.serverId === serverId)
        ? entries.map((entry) => (entry.serverId === serverId ? { ...entry, stage } : entry))
        : entries,
    true,
  );
}

export function clearHostUpdateProgress(): void {
  hostUpdateProgress.setState([], true);
}
