import type { EditorTargetRemoteLaunchInput } from "./target.js";

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export function vscodeRemoteFolderArgs(input: EditorTargetRemoteLaunchInput): string[] {
  return ["--folder-uri", `vscode-remote://ssh-remote+${input.sshHost}${encodePath(input.path)}`];
}

export function zedRemoteArgs(input: EditorTargetRemoteLaunchInput): string[] {
  return [`ssh://${input.sshHost}${encodePath(input.path)}`];
}
