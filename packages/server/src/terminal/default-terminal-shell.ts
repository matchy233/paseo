import { findExecutable } from "../executable-resolution/executable-resolution.js";

interface ResolveDefaultTerminalShellOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  resolveExecutable?: (name: string, env: NodeJS.ProcessEnv) => Promise<string | null>;
}

// Kept apart from terminal.ts so the daemon can resolve the shell without loading node-pty.
// On Windows ComSpec is the command interpreter other tools shell out to, so it is almost always
// cmd.exe and says nothing about the user's preferred shell. PowerShell 7 wins when installed.
export async function resolveDefaultTerminalShell(
  options: ResolveDefaultTerminalShellOptions = {},
): Promise<string> {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;

  if (platform !== "win32") {
    return env.SHELL || "/bin/sh";
  }

  const resolveExecutable =
    options.resolveExecutable ??
    ((name: string, executableEnv: NodeJS.ProcessEnv) =>
      findExecutable(name, { env: executableEnv, probe: false }));
  for (const name of ["pwsh", "powershell"]) {
    const found = await resolveExecutable(name, env);
    if (found) return found;
  }
  return env.ComSpec || env.COMSPEC || "C:\\Windows\\System32\\cmd.exe";
}
