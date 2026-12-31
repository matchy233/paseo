import { DAEMON_WORKER_SHUTDOWN_TIMEOUT_MS } from "./daemon-instance.js";

export interface DaemonWorkerShutdownTarget {
  stop(options: { keepTerminals: boolean }): Promise<void>;
}

export interface RunDaemonWorkerShutdownOptions {
  daemon: DaemonWorkerShutdownTarget | null;
  keepTerminals: boolean;
  successExitCode?: number;
  timeoutMs?: number;
  onTimeout: () => void;
  onMissingDaemon: () => void;
  onClosed: () => void;
  onError: (err: unknown) => void;
}

export async function runDaemonWorkerShutdown(
  options: RunDaemonWorkerShutdownOptions,
): Promise<number> {
  const timeoutMs = options.timeoutMs ?? DAEMON_WORKER_SHUTDOWN_TIMEOUT_MS;
  const forceExit = setTimeout(() => {
    options.onTimeout();
  }, timeoutMs);

  try {
    if (!options.daemon) {
      options.onMissingDaemon();
      clearTimeout(forceExit);
      return 1;
    }
    await options.daemon.stop({ keepTerminals: options.keepTerminals });
    clearTimeout(forceExit);
    options.onClosed();
    return options.successExitCode ?? 0;
  } catch (err) {
    clearTimeout(forceExit);
    options.onError(err);
    return 1;
  }
}
