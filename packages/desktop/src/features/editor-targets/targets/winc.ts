import type { EditorTarget, EditorTargetLaunchInput } from "../target.js";

const COMMANDS = ["winc"] as const;

function location(input: EditorTargetLaunchInput): string {
  if (!input.line) return input.filePath!;
  return input.column
    ? `${input.filePath}:${input.line}:${input.column}`
    : `${input.filePath}:${input.line}`;
}

export const wincTarget: EditorTarget = {
  id: "winc",
  async describe(runtime) {
    return {
      id: this.id,
      label: "Winc",
      kind: "editor",
      icon: await runtime.loadIcon("winc.png"),
    };
  },
  async isInstalled(runtime) {
    return runtime.resolveCommand(COMMANDS) !== null;
  },
  async launch(input, runtime) {
    const command = runtime.resolveCommand(COMMANDS);
    if (!command) throw new Error("Winc is not installed");
    await runtime.spawnDetached({
      command,
      args: input.filePath ? [input.workspacePath, location(input)] : [input.workspacePath],
    });
  },
};
