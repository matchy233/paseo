export interface ProjectEntry {
  readonly projectId: string;
  readonly projectDisplayName: string;
  readonly projectCustomName?: string | null;
  readonly projectRootPath: string;
  readonly projectKind: "git" | "non_git" | "directory";
}

export interface ProjectRow {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly isGit: boolean;
  readonly workspaceCount: number;
}

export function toRows(
  projects: readonly ProjectEntry[],
  workspaceCounts: ReadonlyMap<string, number>,
): ProjectRow[] {
  return projects
    .map((project) => ({
      id: project.projectId,
      name: project.projectCustomName || project.projectDisplayName,
      path: project.projectRootPath,
      isGit: project.projectKind === "git",
      workspaceCount: workspaceCounts.get(project.projectId) ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

export function toggleId(selected: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export type SelectionState = "none" | "some" | "all";

/** Only ids still in `rows` count: a project removed elsewhere drops out of the selection. */
export function selectedIn(rows: readonly ProjectRow[], selected: ReadonlySet<string>): string[] {
  return rows.filter((row) => selected.has(row.id)).map((row) => row.id);
}

export function selectionState(rowCount: number, selectedCount: number): SelectionState {
  if (selectedCount === 0) return "none";
  return selectedCount === rowCount ? "all" : "some";
}

export function toggleAll(rows: readonly ProjectRow[], state: SelectionState): ReadonlySet<string> {
  return state === "all" ? new Set() : new Set(rows.map((row) => row.id));
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function workspaceCountLabel(count: number): string {
  return count === 0 ? "No workspaces" : plural(count, "workspace");
}

export function workspaceTotal(rows: readonly ProjectRow[], ids: readonly string[]): number {
  const chosen = new Set(ids);
  return rows.reduce((total, row) => (chosen.has(row.id) ? total + row.workspaceCount : total), 0);
}

export function confirmMessage(projectCount: number, workspaceCount: number): string {
  const projects = plural(projectCount, "project");
  if (workspaceCount === 0) return `Remove ${projects} from Paseo?`;
  return `Remove ${projects} and ${plural(workspaceCount, "workspace")} from Paseo?`;
}

export function progressLabel(done: number, total: number): string {
  return total > 1 ? `Removing ${done + 1} of ${total}...` : "Removing...";
}

export interface RemovalFailure {
  readonly id: string;
  readonly name: string;
  readonly message: string;
}

export interface RemovalSummary {
  readonly removedCount: number;
  readonly failures: readonly RemovalFailure[];
}

export type RemovalOutcome =
  | { readonly id: string; readonly name: string; readonly ok: true }
  | { readonly id: string; readonly name: string; readonly ok: false; readonly error: unknown };

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "Unknown error";
}

export function summarizeRemoval(outcomes: readonly RemovalOutcome[]): RemovalSummary {
  const failures: RemovalFailure[] = [];
  for (const outcome of outcomes) {
    if (!outcome.ok) {
      failures.push({ id: outcome.id, name: outcome.name, message: errorMessage(outcome.error) });
    }
  }
  return { removedCount: outcomes.length - failures.length, failures };
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*[\d.]+\s*)?\)$/i;

/** `color` at `alpha`; a format it cannot read comes back unchanged, so it stays solid. */
export function withAlpha(color: string, alpha: number): string {
  const hex = HEX.exec(color)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
    const [r, g, b] = [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgb = RGB.exec(color);
  return rgb ? `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})` : color;
}

/**
 * The end of `path` within `max` characters, cut at a separator: the last folders tell projects
 * apart. Web text can only clip its tail, so the start is dropped here instead.
 */
export function tailPath(path: string, max: number): string {
  if (path.length <= max) return path;
  const keep = path.slice(path.length - (max - 1));
  return `…${keep.slice(Math.max(0, keep.search(/[\\/]/)))}`;
}
