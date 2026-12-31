import { execFile } from "node:child_process";
import { promisify } from "node:util";
import treeKill from "tree-kill";
import { z } from "zod";
import { windowsPowerShellPath } from "./spawn.js";

const execFileAsync = promisify(execFile);
const WINDOWS_PRE_SNAPSHOT_TIMEOUT_MS = 1_500;
const WINDOWS_POST_QUERY_TIMEOUT_MS = 1_500;
const WINDOWS_SNAPSHOT_MAX_BUFFER_BYTES = 8 * 1024 * 1024;
const WINDOWS_EXIT_POLL_INTERVAL_MS = 50;
const POWERSHELL_JSON_DATE_PATTERN = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/;

const WindowsProcessRowSchema = z.object({
  ProcessId: z.number().int().positive(),
  ParentProcessId: z.number().int().nonnegative().nullable().optional(),
  CreationDate: z.string().nullable().optional(),
});

export type WindowsProcessRow = z.infer<typeof WindowsProcessRowSchema>;

export interface WindowsProcessSnapshot {
  pid: number;
  creationDate: string;
}

export interface WindowsTreeSnapshot {
  rootPid: number;
  rootCreationDate: string;
  rootCreationMs: number;
  descendants: WindowsProcessSnapshot[];
}

export interface TreeKillTarget {
  pid?: number;
  exitCode?: number | null;
  signalCode?: NodeJS.Signals | null;
  kill(signal?: NodeJS.Signals | number): boolean;
  once?(event: "exit", listener: () => void): unknown;
}

export interface TerminateWithTreeKillOptions {
  gracefulSignal?: NodeJS.Signals;
  forceSignal?: NodeJS.Signals;
  gracefulTimeoutMs: number;
  forceTimeoutMs?: number;
  onForceSignal?: () => void;
  /** Only set for a process spawned as the leader of its own POSIX process group. */
  ownsProcessGroup?: boolean;
  /** Signal only the owned POSIX process group, without enumerating descendants. */
  processGroupOnly?: boolean;
  /**
   * The caller already closed the child's stdin and the child exits on that. On Windows
   * every tree kill is forced, so the grace period runs before the first one.
   */
  stdinClosed?: boolean;
}

export type TerminateWithTreeKillResult =
  | "already-exited"
  | "terminated"
  | "killed"
  | "kill-timeout";

// Injection seam: production wires terminateWithTreeKill; tests wire a fake that
// records which children were terminated as observable state.
export type ProcessTerminator = (
  child: TreeKillTarget,
  options: TerminateWithTreeKillOptions,
) => Promise<TerminateWithTreeKillResult>;

type SignalTreeFn = (
  child: TreeKillTarget,
  signal: NodeJS.Signals,
  timeoutMs?: number,
) => Promise<void>;

type TreeKillRunner = (
  pid: number,
  signal: NodeJS.Signals,
  callback: (error?: Error) => void,
) => void;

interface WindowsCleanupDeps {
  query?: (filter: string | undefined, timeoutMs: number) => Promise<WindowsProcessRow[] | null>;
  isAlive?: (pid: number) => boolean;
  signalTree?: SignalTreeFn;
}

export async function terminateWithTreeKill(
  child: TreeKillTarget,
  options: TerminateWithTreeKillOptions,
): Promise<TerminateWithTreeKillResult> {
  const processGroupId =
    options.ownsProcessGroup && child.pid !== undefined && child.pid > 1 ? child.pid : undefined;
  const launcherExited = isProcessExited(child);
  if (launcherExited && (processGroupId === undefined || !signalGroup(processGroupId, 0))) {
    return "already-exited";
  }

  const waitForExit = createExitWaiter(child, processGroupId);
  const preWaitTree =
    shouldWaitForWindowsStdinExit(child, options) && child.pid !== undefined
      ? await snapshotWindowsTree(child.pid, WINDOWS_PRE_SNAPSHOT_TIMEOUT_MS)
      : null;

  await requestGracefulStop(child, options, processGroupId);
  if (await waitForExit(options.gracefulTimeoutMs)) {
    return preWaitTree !== null
      ? await cleanupSurvivingWindowsDescendantsAfterGracefulExit(preWaitTree, options)
      : "terminated";
  }

  return await forceKillTarget(child, options, processGroupId, preWaitTree, waitForExit);
}

export async function forceKillTarget(
  child: TreeKillTarget,
  options: TerminateWithTreeKillOptions,
  processGroupId: number | undefined,
  preWaitTree: WindowsTreeSnapshot | null,
  waitForExit: (timeoutMs: number) => Promise<boolean>,
  deps?: WindowsCleanupDeps,
): Promise<"killed" | "kill-timeout"> {
  const signalTree = deps?.signalTree ?? signalProcessTree;
  const isAlive = deps?.isAlive ?? isPidAlive;
  options.onForceSignal?.();
  const forceSignal = options.forceSignal ?? "SIGKILL";
  const forceDeadline =
    options.forceTimeoutMs !== undefined ? performance.now() + options.forceTimeoutMs : undefined;

  if (!options.processGroupOnly || processGroupId === undefined) {
    const signalTimeoutMs =
      forceDeadline !== undefined ? Math.max(0, forceDeadline - performance.now()) : undefined;
    await signalTree(child, forceSignal, signalTimeoutMs);
  }
  if (processGroupId !== undefined) {
    // The tree walk loses sight of children once their launcher exits.
    signalGroup(processGroupId, forceSignal);
  }
  if (forceDeadline === undefined) {
    if (preWaitTree !== null) {
      await forceKillWindowsSurvivorsOnce(
        preWaitTree,
        forceSignal,
        WINDOWS_POST_QUERY_TIMEOUT_MS,
        WINDOWS_POST_QUERY_TIMEOUT_MS,
        deps,
      );
    }
    return "killed";
  }
  return await waitForForceKillOutcome(
    child,
    preWaitTree,
    forceSignal,
    forceDeadline,
    waitForExit,
    isAlive,
    deps,
  );
}

async function waitForForceKillOutcome(
  child: TreeKillTarget,
  preWaitTree: WindowsTreeSnapshot | null,
  forceSignal: NodeJS.Signals,
  forceDeadline: number,
  waitForExit: (timeoutMs: number) => Promise<boolean>,
  isAlive: (pid: number) => boolean,
  deps?: WindowsCleanupDeps,
): Promise<"killed" | "kill-timeout"> {
  const remainingMs = Math.max(0, forceDeadline - performance.now());
  if (remainingMs <= 0) {
    const rootExited = isProcessExited(child);
    const descendantsExited =
      preWaitTree === null || preWaitTree.descendants.every((snap) => !isAlive(snap.pid));
    return rootExited && descendantsExited ? "killed" : "kill-timeout";
  }
  const [rootExited, descendantsExited] = await Promise.all([
    waitForExit(remainingMs),
    preWaitTree !== null
      ? cleanupWindowsDescendantsBeforeDeadline(preWaitTree, forceSignal, forceDeadline, deps)
      : Promise.resolve(true),
  ]);
  return rootExited && descendantsExited ? "killed" : "kill-timeout";
}

function shouldWaitForWindowsStdinExit(
  child: TreeKillTarget,
  options: TerminateWithTreeKillOptions,
): boolean {
  return (
    options.stdinClosed === true &&
    process.platform === "win32" &&
    typeof child.pid === "number" &&
    child.pid > 0
  );
}

async function requestGracefulStop(
  child: TreeKillTarget,
  options: TerminateWithTreeKillOptions,
  processGroupId: number | undefined,
): Promise<void> {
  const signal = options.gracefulSignal ?? "SIGTERM";
  if ((isProcessExited(child) || options.processGroupOnly) && processGroupId !== undefined) {
    signalGroup(processGroupId, signal);
  } else if (!shouldWaitForWindowsStdinExit(child, options)) {
    await signalProcessTree(child, signal);
  }
}

export function parseWindowsCreationTimeMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = POWERSHELL_JSON_DATE_PATTERN.exec(value);
  if (match) {
    const ms = Number(match[1]);
    return Number.isFinite(ms) ? ms : null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function clampQueryTimeoutMs(remainingMs: number, maxMs: number): number {
  return Math.max(0, Math.min(Math.floor(remainingMs), maxMs));
}

function indexChildrenByParent(
  rows: readonly WindowsProcessRow[],
): Map<number, WindowsProcessRow[]> {
  const childrenByParent = new Map<number, WindowsProcessRow[]>();
  for (const row of rows) {
    if (row.ParentProcessId == null) continue;
    const siblings = childrenByParent.get(row.ParentProcessId);
    if (siblings) {
      siblings.push(row);
    } else {
      childrenByParent.set(row.ParentProcessId, [row]);
    }
  }
  return childrenByParent;
}

interface OrderedWalkSeed {
  pid: number;
  creationMs: number;
}

function walkOrderedDescendants(
  seeds: readonly OrderedWalkSeed[],
  childrenByParent: ReadonlyMap<number, readonly WindowsProcessRow[]>,
  visited: Set<number>,
): WindowsProcessSnapshot[] {
  const descendants: WindowsProcessSnapshot[] = [];
  const queue: OrderedWalkSeed[] = [...seeds];
  for (const parent of queue) {
    for (const row of childrenByParent.get(parent.pid) ?? []) {
      if (visited.has(row.ProcessId)) continue;
      const childCreationMs = parseWindowsCreationTimeMs(row.CreationDate);
      if (!row.CreationDate || childCreationMs === null || childCreationMs < parent.creationMs) {
        continue;
      }
      visited.add(row.ProcessId);
      queue.push({ pid: row.ProcessId, creationMs: childCreationMs });
      descendants.push({ pid: row.ProcessId, creationDate: row.CreationDate });
    }
  }
  return descendants;
}

export function collectWindowsDescendants(
  rootPid: number,
  rows: readonly WindowsProcessRow[],
): WindowsTreeSnapshot | null {
  const rootRow = rows.find((row) => row.ProcessId === rootPid);
  const rootCreationMs = parseWindowsCreationTimeMs(rootRow?.CreationDate);
  if (!rootRow?.CreationDate || rootCreationMs === null) {
    return null;
  }

  const childrenByParent = indexChildrenByParent(rows);
  const visited = new Set<number>([rootPid]);
  const descendants = walkOrderedDescendants(
    [{ pid: rootPid, creationMs: rootCreationMs }],
    childrenByParent,
    visited,
  );
  return {
    rootPid,
    rootCreationDate: rootRow.CreationDate,
    rootCreationMs,
    descendants,
  };
}

export function collectSurvivingWindowsDescendants(
  preWait: WindowsTreeSnapshot,
  postWaitRows: readonly WindowsProcessRow[],
): WindowsProcessSnapshot[] {
  const rowByPid = new Map<number, WindowsProcessRow>();
  for (const row of postWaitRows) {
    rowByPid.set(row.ProcessId, row);
  }
  const childrenByParent = indexChildrenByParent(postWaitRows);
  const visited = new Set<number>([preWait.rootPid]);
  const survivors: WindowsProcessSnapshot[] = [];
  const seeds: OrderedWalkSeed[] = [];

  const currentRoot = rowByPid.get(preWait.rootPid);
  const rootReused =
    currentRoot !== undefined && currentRoot.CreationDate !== preWait.rootCreationDate;
  if (!rootReused) {
    seeds.push({ pid: preWait.rootPid, creationMs: preWait.rootCreationMs });
  }

  for (const snap of preWait.descendants) {
    const current = rowByPid.get(snap.pid);
    const snapCreationMs = parseWindowsCreationTimeMs(snap.creationDate);
    if (snapCreationMs === null) continue;
    const pidReused = current !== undefined && current.CreationDate !== snap.creationDate;
    if (pidReused) continue;
    visited.add(snap.pid);
    seeds.push({ pid: snap.pid, creationMs: snapCreationMs });
    if (current !== undefined) {
      survivors.push(snap);
    }
  }

  survivors.push(...walkOrderedDescendants(seeds, childrenByParent, visited));
  return survivors;
}

function resolveSurvivingWindowsDescendants(
  preWait: WindowsTreeSnapshot,
  postWaitRows: readonly WindowsProcessRow[] | null,
  isAlive: (pid: number) => boolean,
): WindowsProcessSnapshot[] {
  if (postWaitRows === null) {
    return preWait.descendants.filter((snap) => isAlive(snap.pid));
  }
  return collectSurvivingWindowsDescendants(preWait, postWaitRows);
}

export function filterMatchingWindowsSnapshots(
  snapshots: readonly WindowsProcessSnapshot[],
  currentRows: readonly WindowsProcessRow[],
): WindowsProcessSnapshot[] {
  const creationDateByPid = new Map<number, string>();
  for (const row of currentRows) {
    if (row.CreationDate) {
      creationDateByPid.set(row.ProcessId, row.CreationDate);
    }
  }
  return snapshots.filter((snap) => creationDateByPid.get(snap.pid) === snap.creationDate);
}

export function parseWindowsProcessRows(stdout: string): WindowsProcessRow[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  const parsed: unknown = JSON.parse(trimmed);
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const rows: WindowsProcessRow[] = [];
  for (const item of items) {
    const validated = WindowsProcessRowSchema.safeParse(item);
    if (validated.success) rows.push(validated.data);
  }
  return rows;
}

async function queryWindowsProcesses(
  filter: string | undefined,
  timeoutMs: number,
): Promise<WindowsProcessRow[] | null> {
  const clampedMs = Math.floor(timeoutMs);
  if (clampedMs <= 0) return null;
  const query = filter
    ? `Get-CimInstance Win32_Process -Filter '${filter}'`
    : "Get-CimInstance Win32_Process";
  const command = `${query} | Select-Object ProcessId,ParentProcessId,CreationDate | ConvertTo-Json -Compress`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), clampedMs);
  try {
    const { stdout } = await execFileAsync(
      windowsPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-Command", command],
      {
        encoding: "utf8",
        signal: controller.signal,
        timeout: clampedMs,
        maxBuffer: WINDOWS_SNAPSHOT_MAX_BUFFER_BYTES,
        windowsHide: true,
      },
    );
    return parseWindowsProcessRows(stdout);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function snapshotWindowsTree(
  rootPid: number,
  timeoutMs: number,
): Promise<WindowsTreeSnapshot | null> {
  const rows = await queryWindowsProcesses(undefined, timeoutMs);
  return rows !== null ? collectWindowsDescendants(rootPid, rows) : null;
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

interface WindowsExitPollDeps {
  isAlive?: (pid: number) => boolean;
  query?: (filter: string, timeoutMs: number) => Promise<WindowsProcessRow[] | null>;
}

export async function waitForWindowsSnapshotsExit(
  survivors: readonly WindowsProcessSnapshot[],
  timeoutMs: number,
  deps?: WindowsExitPollDeps,
): Promise<boolean> {
  const isAlive = deps?.isAlive ?? isPidAlive;
  const query = deps?.query ?? queryWindowsProcesses;
  const deadline = performance.now() + timeoutMs;
  let remaining = survivors;
  while (remaining.length > 0) {
    const alive = remaining.filter((snap) => isAlive(snap.pid));
    if (alive.length === 0) return true;
    const queryTimeoutMs = clampQueryTimeoutMs(
      deadline - performance.now(),
      WINDOWS_POST_QUERY_TIMEOUT_MS,
    );
    if (queryTimeoutMs <= 0) return false;
    const filter = alive.map((snap) => `ProcessId = ${snap.pid}`).join(" OR ");
    const currentRows = await query(filter, queryTimeoutMs);
    remaining = currentRows !== null ? filterMatchingWindowsSnapshots(alive, currentRows) : alive;
    if (remaining.length === 0) return true;
    const waitMs = deadline - performance.now();
    if (waitMs <= 0) return false;
    await new Promise<void>((resolve) =>
      setTimeout(resolve, Math.min(WINDOWS_EXIT_POLL_INTERVAL_MS, waitMs)),
    );
  }
  return true;
}

async function killWindowsSnapshots(
  survivors: readonly WindowsProcessSnapshot[],
  forceSignal: NodeJS.Signals,
  timeoutMs: number | undefined,
  signalTree: SignalTreeFn = signalProcessTree,
): Promise<void> {
  await Promise.all(
    survivors.map((snap) =>
      signalTree(
        {
          pid: snap.pid,
          kill: () => false,
        },
        forceSignal,
        timeoutMs,
      ),
    ),
  );
}

async function forceKillWindowsSurvivorsOnce(
  preWait: WindowsTreeSnapshot,
  forceSignal: NodeJS.Signals,
  queryTimeoutMs: number,
  killTimeoutMs: number | undefined,
  deps?: WindowsCleanupDeps,
): Promise<WindowsProcessSnapshot[]> {
  const query = deps?.query ?? queryWindowsProcesses;
  const isAlive = deps?.isAlive ?? isPidAlive;
  const signalTree = deps?.signalTree ?? signalProcessTree;
  const postWaitRows = await query(undefined, queryTimeoutMs);
  const survivors = resolveSurvivingWindowsDescendants(preWait, postWaitRows, isAlive);
  if (survivors.length > 0) {
    await killWindowsSnapshots(survivors, forceSignal, killTimeoutMs, signalTree);
  }
  return survivors;
}

export async function cleanupSurvivingWindowsDescendantsAfterGracefulExit(
  preWait: WindowsTreeSnapshot,
  options: TerminateWithTreeKillOptions,
  deps?: WindowsCleanupDeps,
): Promise<"terminated" | "killed" | "kill-timeout"> {
  const query = deps?.query ?? queryWindowsProcesses;
  const isAlive = deps?.isAlive ?? isPidAlive;
  const signalTree = deps?.signalTree ?? signalProcessTree;
  const postWaitRows = await query(undefined, WINDOWS_POST_QUERY_TIMEOUT_MS);
  const survivors = resolveSurvivingWindowsDescendants(preWait, postWaitRows, isAlive);
  if (survivors.length === 0) {
    return "terminated";
  }
  options.onForceSignal?.();
  const forceSignal = options.forceSignal ?? "SIGKILL";
  const forceDeadline =
    options.forceTimeoutMs !== undefined ? performance.now() + options.forceTimeoutMs : undefined;
  const killTimeoutMs =
    forceDeadline !== undefined ? Math.max(0, forceDeadline - performance.now()) : undefined;
  await killWindowsSnapshots(survivors, forceSignal, killTimeoutMs, signalTree);
  if (forceDeadline === undefined) {
    return "killed";
  }
  const remainingMs = Math.max(0, forceDeadline - performance.now());
  if (remainingMs <= 0) {
    return survivors.every((snap) => !isAlive(snap.pid)) ? "killed" : "kill-timeout";
  }
  return (await waitForWindowsSnapshotsExit(survivors, remainingMs, { isAlive, query }))
    ? "killed"
    : "kill-timeout";
}

async function cleanupWindowsDescendantsBeforeDeadline(
  preWait: WindowsTreeSnapshot,
  forceSignal: NodeJS.Signals,
  forceDeadline: number,
  deps?: WindowsCleanupDeps,
): Promise<boolean> {
  const isAlive = deps?.isAlive ?? isPidAlive;
  const query = deps?.query ?? queryWindowsProcesses;
  const queryTimeoutMs = clampQueryTimeoutMs(
    forceDeadline - performance.now(),
    WINDOWS_POST_QUERY_TIMEOUT_MS,
  );
  if (queryTimeoutMs <= 0) {
    return preWait.descendants.every((snap) => !isAlive(snap.pid));
  }
  const survivors = await forceKillWindowsSurvivorsOnce(
    preWait,
    forceSignal,
    queryTimeoutMs,
    Math.max(0, forceDeadline - performance.now()),
    deps,
  );
  if (survivors.length === 0) {
    return true;
  }
  const remainingMs = Math.max(0, forceDeadline - performance.now());
  if (remainingMs <= 0) {
    return survivors.every((snap) => !isAlive(snap.pid));
  }
  return await waitForWindowsSnapshotsExit(survivors, remainingMs, { isAlive, query });
}

function createExitWaiter(
  child: TreeKillTarget,
  processGroupId: number | undefined,
): (timeoutMs: number) => Promise<boolean> {
  if (processGroupId !== undefined) {
    return (timeoutMs) => waitForProcessGroupExit(processGroupId, timeoutMs);
  }
  const exitPromise = waitForProcessExit(child);
  return (timeoutMs) => waitForExitOrTimeout(exitPromise, timeoutMs);
}

function signalGroup(groupId: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-groupId, signal);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // macOS reports EPERM for a process group whose remaining members are zombies.
    if (code === "ESRCH" || (process.platform === "darwin" && code === "EPERM")) return false;
    throw error;
  }
}

async function waitForProcessGroupExit(groupId: number, timeoutMs: number): Promise<boolean> {
  const deadline = performance.now() + timeoutMs;
  while (signalGroup(groupId, 0)) {
    const remainingMs = deadline - performance.now();
    if (remainingMs <= 0) return false;
    await new Promise<void>((resolve) => setTimeout(resolve, Math.min(50, remainingMs)));
  }
  return true;
}

export function signalProcessTree(
  child: TreeKillTarget,
  signal: NodeJS.Signals,
  timeoutMs?: number,
  runTreeKill: TreeKillRunner = treeKill,
): Promise<void> {
  if (isProcessExited(child)) {
    return Promise.resolve();
  }

  const pid = child.pid;
  if (typeof pid !== "number" || pid <= 0) {
    signalDirectChild(child, signal);
    return Promise.resolve();
  }

  if (timeoutMs !== undefined && timeoutMs <= 0) {
    signalDirectChild(child, signal);
    return Promise.resolve();
  }

  const treeKillDone = new Promise<void>((resolve) => {
    runTreeKill(pid, signal, (error) => {
      if (error) {
        signalDirectChild(child, signal);
      }
      resolve();
    });
  });

  if (timeoutMs === undefined) {
    return treeKillDone;
  }

  let timer: NodeJS.Timeout | null = null;
  const timeoutDone = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      signalDirectChild(child, signal);
      resolve();
    }, timeoutMs);
  });

  return Promise.race([treeKillDone, timeoutDone]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function signalDirectChild(child: TreeKillTarget, signal: NodeJS.Signals): void {
  try {
    child.kill(signal);
  } catch {
    // Ignore cleanup races.
  }
}

function isProcessExited(child: TreeKillTarget): boolean {
  return (
    (child.exitCode !== null && child.exitCode !== undefined) ||
    (child.signalCode !== null && child.signalCode !== undefined)
  );
}

function waitForProcessExit(child: TreeKillTarget): Promise<void> {
  if (isProcessExited(child)) {
    return Promise.resolve();
  }
  if (!child.once) {
    return new Promise(() => undefined);
  }

  return new Promise((resolve) => {
    child.once?.("exit", resolve);
  });
}

async function waitForExitOrTimeout(
  exitPromise: Promise<void>,
  timeoutMs: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | null = null;
  try {
    return await Promise.race([
      exitPromise.then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
