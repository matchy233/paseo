import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  clampQueryTimeoutMs,
  cleanupSurvivingWindowsDescendantsAfterGracefulExit,
  collectSurvivingWindowsDescendants,
  collectWindowsDescendants,
  filterMatchingWindowsSnapshots,
  forceKillTarget,
  parseWindowsCreationTimeMs,
  parseWindowsProcessRows,
  signalProcessTree,
  terminateWithTreeKill,
  waitForWindowsSnapshotsExit,
} from "./tree-kill.js";

const pollIntervalMs = 50;

let tempDir: string | null = null;
let ownerProcess: ChildProcess | null = null;
let descendantPid: number | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isProcessRunning(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(
  check: () => Promise<boolean> | boolean,
  timeoutMs: number,
  message: string,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  async function poll(): Promise<void> {
    if (await check()) return;
    if (Date.now() >= deadline) throw new Error(message);
    await sleep(pollIntervalMs);
    return poll();
  }
  return poll();
}

async function readPidFileNumber(filePath: string): Promise<number | null> {
  try {
    const raw = (await readFile(filePath, "utf-8")).trim();
    const pid = Number.parseInt(raw, 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function killIfRunning(pid: number | null | undefined): void {
  if (!pid || !isProcessRunning(pid)) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Ignore cleanup races.
  }
}

function spawnOwnerWithDescendant(options: {
  childPidPath: string;
  detachedDescendant: boolean;
}): ChildProcess {
  const descendantOptions = options.detachedDescendant
    ? '{ detached: true, stdio: "ignore" }'
    : '{ stdio: "ignore" }';
  const childUnref = options.detachedDescendant ? "child.unref();" : "";

  return spawn(
    process.execPath,
    [
      "-e",
      `
        const { spawn } = require("node:child_process");
        process.on("SIGTERM", () => {});
        const child = spawn(process.execPath, [
          "-e",
          ${JSON.stringify(`
            const fs = require("node:fs");
            process.on("SIGTERM", () => {});
            fs.writeFileSync(${JSON.stringify(options.childPidPath)}, String(process.pid));
            setInterval(() => {}, 1000);
          `)}
        ], ${descendantOptions});
        ${childUnref}
        setInterval(() => {}, 1000);
      `,
    ],
    { stdio: "ignore" },
  );
}

async function waitForFixtureReady(childPidPath: string): Promise<void> {
  await waitFor(
    async () => {
      descendantPid = await readPidFileNumber(childPidPath);
      return (
        isProcessRunning(ownerProcess?.pid ?? -1) &&
        descendantPid !== null &&
        isProcessRunning(descendantPid)
      );
    },
    5000,
    "owner descendant did not become running in time",
  );
}

async function expectOwnerAndDescendantStopped(message: string): Promise<void> {
  await waitFor(
    () => !isProcessRunning(ownerProcess?.pid ?? -1) && !isProcessRunning(descendantPid ?? -1),
    5000,
    message,
  );
}

afterEach(async () => {
  killIfRunning(ownerProcess?.pid);
  killIfRunning(descendantPid);
  ownerProcess = null;
  descendantPid = null;

  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
    tempDir = null;
  }
});

describe("terminateWithTreeKill", () => {
  test.runIf(process.platform === "win32")(
    "kills Windows descendants through taskkill tree cleanup",
    async () => {
      tempDir = await mkdtemp(join(tmpdir(), "paseo-server-tree-kill-"));
      const childPidPath = join(tempDir, "descendant.pid");

      ownerProcess = spawnOwnerWithDescendant({
        childPidPath,
        detachedDescendant: false,
      });
      expect(ownerProcess.pid).toBeTypeOf("number");
      await waitForFixtureReady(childPidPath);

      const result = await terminateWithTreeKill(ownerProcess, {
        gracefulTimeoutMs: 2000,
        forceTimeoutMs: 2000,
      });

      // tree-kill uses taskkill /T /F on Windows, so the first signal is already forceful.
      expect(result).toBe("terminated");
      await expectOwnerAndDescendantStopped(
        "owner or Windows descendant survived terminateWithTreeKill",
      );
    },
  );

  test("force-kills a tree whose root outlives its closed stdin", async () => {
    tempDir = await mkdtemp(join(tmpdir(), "paseo-server-tree-kill-"));
    const childPidPath = join(tempDir, "descendant.pid");

    ownerProcess = spawnOwnerWithDescendant({ childPidPath, detachedDescendant: false });
    await waitForFixtureReady(childPidPath);

    const result = await terminateWithTreeKill(ownerProcess, {
      stdinClosed: true,
      gracefulTimeoutMs: 100,
      forceTimeoutMs: 2000,
    });

    expect(result).toBe("killed");
    await expectOwnerAndDescendantStopped(
      "owner or descendant survived a stop after stdin was closed",
    );
  });

  test.runIf(process.platform === "win32")(
    "kills surviving Windows descendants when root exits cleanly on stdin EOF",
    async () => {
      tempDir = await mkdtemp(join(tmpdir(), "paseo-server-tree-kill-"));
      const childPidPath = join(tempDir, "descendant.pid");

      ownerProcess = spawn(
        process.execPath,
        [
          "-e",
          `
            const { spawn } = require("node:child_process");
            const child = spawn(process.execPath, [
              "-e",
              ${JSON.stringify(`
                const fs = require("node:fs");
                process.on("SIGTERM", () => {});
                fs.writeFileSync(${JSON.stringify(childPidPath)}, String(process.pid));
                setInterval(() => {}, 1000);
              `)}
            ], { detached: true, stdio: "ignore" });
            child.unref();
            process.stdin.resume();
            process.stdin.once("end", () => {
              setTimeout(() => process.exit(0), 1200);
            });
          `,
        ],
        { stdio: ["pipe", "ignore", "ignore"] },
      );
      await waitForFixtureReady(childPidPath);

      ownerProcess.stdin?.end();
      const result = await terminateWithTreeKill(ownerProcess, {
        stdinClosed: true,
        gracefulTimeoutMs: 3000,
        forceTimeoutMs: 2000,
      });

      expect(ownerProcess.exitCode).toBe(0);
      expect(result).toBe("killed");
      await expectOwnerAndDescendantStopped(
        "surviving Windows descendant outlived root exiting on stdin EOF",
      );
    },
  );

  test.runIf(process.platform === "win32")(
    "kills a Windows descendant spawned after the pre-wait snapshot during graceful exit",
    async () => {
      tempDir = await mkdtemp(join(tmpdir(), "paseo-server-tree-kill-"));
      const childPidPath = join(tempDir, "late-descendant.pid");

      ownerProcess = spawn(
        process.execPath,
        [
          "-e",
          `
            const { spawn } = require("node:child_process");
            process.stdin.resume();
            process.stdin.once("end", () => {
              // Spawn after the pre-wait snapshot completes (simulating a SessionEnd hook child).
              setTimeout(() => {
                const child = spawn(process.execPath, [
                  "-e",
                  ${JSON.stringify(`
                    const fs = require("node:fs");
                    process.on("SIGTERM", () => {});
                    fs.writeFileSync(${JSON.stringify(childPidPath)}, String(process.pid));
                    setInterval(() => {}, 1000);
                  `)}
                ], { detached: true, stdio: "ignore" });
                child.unref();
                setTimeout(() => process.exit(0), 400);
              }, 1500);
            });
          `,
        ],
        { stdio: ["pipe", "ignore", "ignore"] },
      );
      await waitFor(
        () => isProcessRunning(ownerProcess?.pid ?? -1),
        5000,
        "owner process did not start",
      );

      ownerProcess.stdin?.end();
      const result = await terminateWithTreeKill(ownerProcess, {
        stdinClosed: true,
        gracefulTimeoutMs: 4000,
        forceTimeoutMs: 2000,
      });

      descendantPid = await readPidFileNumber(childPidPath);
      expect(ownerProcess.exitCode).toBe(0);
      expect(descendantPid).toBeTypeOf("number");
      expect(result).toBe("killed");
      await expectOwnerAndDescendantStopped(
        "late-spawned Windows descendant survived graceful root exit",
      );
    },
    15_000,
  );

  test.runIf(process.platform === "win32")(
    "returns terminated without force signal when Windows descendants exit with root on stdin EOF",
    async () => {
      tempDir = await mkdtemp(join(tmpdir(), "paseo-server-tree-kill-"));
      const childPidPath = join(tempDir, "descendant.pid");
      let forceSignaled = false;

      ownerProcess = spawn(
        process.execPath,
        [
          "-e",
          `
            const { spawn } = require("node:child_process");
            const child = spawn(process.execPath, [
              "-e",
              ${JSON.stringify(`
                const fs = require("node:fs");
                fs.writeFileSync(${JSON.stringify(childPidPath)}, String(process.pid));
                process.stdin.resume();
                process.stdin.once("end", () => process.exit(0));
              `)}
            ], { stdio: ["pipe", "ignore", "ignore"] });
            process.stdin.resume();
            process.stdin.once("end", () => {
              child.stdin.end();
              child.once("exit", () => process.exit(0));
            });
          `,
        ],
        { stdio: ["pipe", "ignore", "ignore"] },
      );
      await waitForFixtureReady(childPidPath);

      ownerProcess.stdin?.end();
      const result = await terminateWithTreeKill(ownerProcess, {
        stdinClosed: true,
        gracefulTimeoutMs: 2000,
        forceTimeoutMs: 2000,
        onForceSignal: () => {
          forceSignaled = true;
        },
      });

      expect(ownerProcess.exitCode).toBe(0);
      expect(result).toBe("terminated");
      expect(forceSignaled).toBe(false);
      await expectOwnerAndDescendantStopped(
        "owner or cleanly exiting Windows descendant still running",
      );
    },
  );

  test("collects CreationDate-ordered Windows descendants and rejects PID-reuse false parents", () => {
    expect(parseWindowsCreationTimeMs("/Date(1733690000000)/")).toBe(1733690000000);
    expect(parseWindowsCreationTimeMs("/Date(1733690000000-0500)/")).toBe(1733690000000);
    expect(parseWindowsCreationTimeMs("2026-12-09T01:30:00.000Z")).toBe(
      Date.parse("2026-12-09T01:30:00.000Z"),
    );
    expect(parseWindowsCreationTimeMs("")).toBeNull();
    expect(parseWindowsCreationTimeMs(null)).toBeNull();

    const singleRow = parseWindowsProcessRows(
      JSON.stringify({ ProcessId: 20, ParentProcessId: 10, CreationDate: "/Date(1000)/" }),
    );
    expect(singleRow).toEqual([
      { ProcessId: 20, ParentProcessId: 10, CreationDate: "/Date(1000)/" },
    ]);
    expect(parseWindowsProcessRows("   ")).toEqual([]);

    const rows = parseWindowsProcessRows(
      JSON.stringify([
        { ProcessId: 10, ParentProcessId: 1, CreationDate: "/Date(5000)/" },
        // Older survivor from a previous dead process whose PID was reused as 10.
        { ProcessId: 15, ParentProcessId: 10, CreationDate: "/Date(4000)/" },
        { ProcessId: 16, ParentProcessId: 15, CreationDate: "/Date(4500)/" },
        // Child created in the exact same millisecond as root must still be included.
        { ProcessId: 19, ParentProcessId: 10, CreationDate: "/Date(5000)/" },
        { ProcessId: 20, ParentProcessId: 10, CreationDate: "/Date(6000)/" },
        // Grandchild older than its reported parent 20 must also be excluded.
        { ProcessId: 25, ParentProcessId: 20, CreationDate: "/Date(5500)/" },
        { ProcessId: 30, ParentProcessId: 20, CreationDate: "/Date(7000)/" },
        { ProcessId: 40, ParentProcessId: 10, CreationDate: null },
        { ProcessId: 41, ParentProcessId: 10, CreationDate: "" },
        { ProcessId: 50, ParentProcessId: 99, CreationDate: "/Date(8000)/" },
      ]),
    );
    const snapshot = collectWindowsDescendants(10, rows);
    expect(snapshot).toEqual({
      rootPid: 10,
      rootCreationDate: "/Date(5000)/",
      rootCreationMs: 5000,
      descendants: [
        { pid: 19, creationDate: "/Date(5000)/" },
        { pid: 20, creationDate: "/Date(6000)/" },
        { pid: 30, creationDate: "/Date(7000)/" },
      ],
    });

    // Missing root row cannot anchor CreationDate safely.
    expect(
      collectWindowsDescendants(
        999,
        parseWindowsProcessRows(
          JSON.stringify([{ ProcessId: 20, ParentProcessId: 999, CreationDate: "/Date(6000)/" }]),
        ),
      ),
    ).toBeNull();

    const matching = filterMatchingWindowsSnapshots(snapshot!.descendants, [
      { ProcessId: 20, ParentProcessId: 10, CreationDate: "/Date(9999)/" },
      { ProcessId: 30, ParentProcessId: 20, CreationDate: "/Date(7000)/" },
    ]);
    expect(matching).toEqual([{ pid: 30, creationDate: "/Date(7000)/" }]);

    // Post-wait merge discovers a late child spawned after the pre-wait snapshot, as well as
    // a late grandchild of a pre-wait child (20) that already exited, while ignoring older
    // PID-reused children.
    const mergedAfterRootExit = collectSurvivingWindowsDescendants(snapshot!, [
      { ProcessId: 15, ParentProcessId: 10, CreationDate: "/Date(4000)/" },
      { ProcessId: 30, ParentProcessId: 20, CreationDate: "/Date(7000)/" },
      { ProcessId: 60, ParentProcessId: 10, CreationDate: "/Date(7500)/" },
      { ProcessId: 61, ParentProcessId: 60, CreationDate: "/Date(7600)/" },
      { ProcessId: 65, ParentProcessId: 20, CreationDate: "/Date(7700)/" },
    ]);
    expect(mergedAfterRootExit).toEqual([
      { pid: 30, creationDate: "/Date(7000)/" },
      { pid: 60, creationDate: "/Date(7500)/" },
      { pid: 65, creationDate: "/Date(7700)/" },
      { pid: 61, creationDate: "/Date(7600)/" },
    ]);

    // If rootPid was reused by a newer process with a different CreationDate, do not walk
    // new children of the reused rootPid; only retain matching pre-wait descendants.
    const mergedAfterRootReuse = collectSurvivingWindowsDescendants(snapshot!, [
      { ProcessId: 10, ParentProcessId: 1, CreationDate: "/Date(9000)/" },
      { ProcessId: 70, ParentProcessId: 10, CreationDate: "/Date(9100)/" },
      { ProcessId: 30, ParentProcessId: 20, CreationDate: "/Date(7000)/" },
    ]);
    expect(mergedAfterRootReuse).toEqual([{ pid: 30, creationDate: "/Date(7000)/" }]);
  });

  test("clamps Windows snapshot query timeouts to remaining force deadline", async () => {
    expect(clampQueryTimeoutMs(5000, 1500)).toBe(1500);
    expect(clampQueryTimeoutMs(320.9, 1500)).toBe(320);
    expect(clampQueryTimeoutMs(0, 1500)).toBe(0);
    expect(clampQueryTimeoutMs(-10, 1500)).toBe(0);

    const observedTimeouts: number[] = [];
    const startedAt = performance.now();
    const exited = await waitForWindowsSnapshotsExit(
      [{ pid: 999999, creationDate: "/Date(1000)/" }],
      180,
      {
        isAlive: () => true,
        query: async (_filter, timeoutMs) => {
          observedTimeouts.push(timeoutMs);
          await sleep(60);
          return [{ ProcessId: 999999, ParentProcessId: 1, CreationDate: "/Date(1000)/" }];
        },
      },
    );
    const elapsedMs = performance.now() - startedAt;
    expect(exited).toBe(false);
    expect(observedTimeouts.length).toBeGreaterThan(0);
    for (const timeoutMs of observedTimeouts) {
      expect(timeoutMs).toBeGreaterThan(0);
      expect(timeoutMs).toBeLessThanOrEqual(180);
    }
    expect(elapsedMs).toBeLessThan(600);
  });

  test("bounds a stalled signalProcessTree call and reports kill-timeout instead of hanging or claiming killed", async () => {
    const directSignals: Array<NodeJS.Signals | number | undefined> = [];
    const stubbornChild = {
      pid: 424242,
      exitCode: null,
      signalCode: null,
      kill: (signal?: NodeJS.Signals | number) => {
        directSignals.push(signal);
        return true;
      },
    };
    const stalledTreeKill = () => {
      // Never invokes callback (simulating a hung taskkill).
    };

    const t0 = performance.now();
    await signalProcessTree(stubbornChild, "SIGKILL", 60, stalledTreeKill);
    expect(performance.now() - t0).toBeLessThan(300);
    expect(directSignals).toEqual(["SIGKILL"]);

    const forceStart = performance.now();
    const forceResult = await forceKillTarget(
      stubbornChild,
      { gracefulTimeoutMs: 100, forceTimeoutMs: 100 },
      undefined,
      null,
      async (ms) => {
        await sleep(ms);
        return false;
      },
      {
        signalTree: async (_child, _signal, timeoutMs) => {
          // Consume the entire remaining budget.
          await sleep(timeoutMs ?? 5000);
        },
      },
    );
    expect(forceResult).toBe("kill-timeout");
    expect(performance.now() - forceStart).toBeLessThan(400);
  });

  test("falls back to alive preWait descendants and never falsely reports terminated/killed when CIM queries return null", async () => {
    const preWait = {
      rootPid: 10,
      rootCreationDate: "/Date(5000)/",
      rootCreationMs: 5000,
      descendants: [
        { pid: 20, creationDate: "/Date(6000)/" },
        { pid: 30, creationDate: "/Date(7000)/" },
      ],
    };

    // 1. waitForWindowsSnapshotsExit must keep polling when query returns null (never clear remaining).
    let checks = 0;
    const stayedAlive = await waitForWindowsSnapshotsExit(
      [{ pid: 20, creationDate: "/Date(6000)/" }],
      120,
      {
        isAlive: () => true,
        query: async () => {
          checks += 1;
          return null;
        },
      },
    );
    expect(stayedAlive).toBe(false);
    expect(checks).toBeGreaterThan(0);

    // 2. cleanupSurvivingWindowsDescendantsAfterGracefulExit must still kill alive preWait
    // descendants when post-wait CIM query returns null, and return kill-timeout if they stay alive.
    const killedPids: number[] = [];
    let forceSignaled = false;
    const alivePids = new Set<number>([20]);
    const stillAliveOutcome = await cleanupSurvivingWindowsDescendantsAfterGracefulExit(
      preWait,
      {
        gracefulTimeoutMs: 100,
        forceTimeoutMs: 100,
        onForceSignal: () => {
          forceSignaled = true;
        },
      },
      {
        query: async () => null,
        isAlive: (pid) => alivePids.has(pid),
        signalTree: async (target) => {
          if (target.pid) killedPids.push(target.pid);
        },
      },
    );
    expect(forceSignaled).toBe(true);
    expect(killedPids).toEqual([20]);
    expect(stillAliveOutcome).toBe("kill-timeout");

    // 3. Once the killed preWait descendant actually stops being alive, cleanup returns "killed".
    const exitedOutcome = await cleanupSurvivingWindowsDescendantsAfterGracefulExit(
      preWait,
      { gracefulTimeoutMs: 100, forceTimeoutMs: 100 },
      {
        query: async () => null,
        isAlive: (pid) => alivePids.has(pid),
        signalTree: async (target) => {
          if (target.pid) alivePids.delete(target.pid);
        },
      },
    );
    expect(exitedOutcome).toBe("killed");
  });

  test.runIf(process.platform !== "win32")(
    "force-kills descendants that started their own process group",
    async () => {
      tempDir = await mkdtemp(join(tmpdir(), "paseo-server-tree-kill-"));
      const childPidPath = join(tempDir, "descendant.pid");

      ownerProcess = spawnOwnerWithDescendant({
        childPidPath,
        detachedDescendant: true,
      });
      expect(ownerProcess.pid).toBeTypeOf("number");
      await waitForFixtureReady(childPidPath);

      const result = await terminateWithTreeKill(ownerProcess, {
        gracefulTimeoutMs: 100,
        forceTimeoutMs: 2000,
      });

      expect(result).toBe("killed");
      await expectOwnerAndDescendantStopped(
        "owner or separate-process-group descendant survived terminateWithTreeKill",
      );
    },
  );
});
