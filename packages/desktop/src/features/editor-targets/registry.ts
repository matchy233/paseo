import type {
  EditorTarget,
  EditorTargetDescriptor,
  EditorTargetLaunchInput,
  EditorTargetRuntime,
} from "./target.js";
import { androidStudioTarget } from "./targets/android-studio.js";
import { antigravityTarget } from "./targets/antigravity.js";
import { aquaTarget } from "./targets/aqua.js";
import { clionTarget } from "./targets/clion.js";
import { cursorTarget } from "./targets/cursor.js";
import { datagripTarget } from "./targets/datagrip.js";
import { dataspellTarget } from "./targets/dataspell.js";
import { explorerTarget, fileManagerTarget, finderTarget } from "./targets/file-manager.js";
import { golandTarget } from "./targets/goland.js";
import { intellijIdeaTarget } from "./targets/intellij-idea.js";
import { kiroTarget } from "./targets/kiro.js";
import { phpstormTarget } from "./targets/phpstorm.js";
import { pycharmTarget } from "./targets/pycharm.js";
import { riderTarget } from "./targets/rider.js";
import { rubymineTarget } from "./targets/rubymine.js";
import { rustroverTarget } from "./targets/rustrover.js";
import { traeTarget } from "./targets/trae.js";
import { vscodiumTarget } from "./targets/vscodium.js";
import { vscodeInsidersTarget } from "./targets/vscode-insiders.js";
import { vscodeTarget } from "./targets/vscode.js";
import { webstormTarget } from "./targets/webstorm.js";
import { xcodeTarget } from "./targets/xcode.js";
import { zedTarget } from "./targets/zed.js";

export const EDITOR_TARGETS: readonly EditorTarget[] = [
  cursorTarget,
  traeTarget,
  kiroTarget,
  vscodeTarget,
  vscodeInsidersTarget,
  vscodiumTarget,
  zedTarget,
  antigravityTarget,
  androidStudioTarget,
  xcodeTarget,
  intellijIdeaTarget,
  aquaTarget,
  clionTarget,
  datagripTarget,
  dataspellTarget,
  golandTarget,
  phpstormTarget,
  pycharmTarget,
  riderTarget,
  rubymineTarget,
  rustroverTarget,
  webstormTarget,
  finderTarget,
  explorerTarget,
  fileManagerTarget,
];

export interface ListEditorTargetsOptions {
  /**
   * Absolute workspace root. Without it, targets that declare
   * `supportsWorkspace` are left out — there is nothing to match them against.
   */
  workspacePath?: string;
  /** List only editors that can open a folder over SSH; the workspace lives on another machine. */
  remote?: boolean;
}

export async function listAvailableEditorTargets(
  runtime: EditorTargetRuntime,
  targets: readonly EditorTarget[] = EDITOR_TARGETS,
  options: ListEditorTargetsOptions = {},
): Promise<EditorTargetDescriptor[]> {
  const workspacePath =
    options.workspacePath && runtime.isAbsolutePath(options.workspacePath)
      ? options.workspacePath
      : null;
  const descriptors: EditorTargetDescriptor[] = [];
  for (const target of targets) {
    if (options.remote) {
      if (target.launchRemote && (await target.isInstalled(runtime))) {
        descriptors.push(await target.describe(runtime));
      }
      continue;
    }
    if (!(await target.isInstalled(runtime))) continue;
    if (!target.supportsWorkspace) {
      descriptors.push(await target.describe(runtime));
      continue;
    }
    if (!workspacePath) continue;
    if (!(await target.supportsWorkspace(workspacePath, runtime))) continue;
    descriptors.push(await target.describe(runtime));
  }
  return descriptors;
}

export function getEditorTarget(
  id: string,
  targets: readonly EditorTarget[] = EDITOR_TARGETS,
): EditorTarget {
  const target = targets.find((candidate) => candidate.id === id);
  if (!target) throw new Error(`Unknown editor target: ${id}`);
  return target;
}

async function openRemoteEditorTarget(
  request: { editorId: string; workspacePath: string; sshHost: string },
  runtime: EditorTargetRuntime,
  targets: readonly EditorTarget[],
): Promise<void> {
  if (!request.workspacePath.startsWith("/")) {
    throw new Error("Remote workspace path must be absolute");
  }
  const target = getEditorTarget(request.editorId, targets);
  const descriptor = await target.describe(runtime);
  if (!target.launchRemote) {
    throw new Error(`${descriptor.label} cannot open a remote SSH workspace`);
  }
  if (!(await target.isInstalled(runtime))) {
    throw new Error(`Editor target unavailable: ${descriptor.label}`);
  }
  await target.launchRemote({ sshHost: request.sshHost, path: request.workspacePath }, runtime);
}

export async function openEditorTarget(
  request: EditorTargetLaunchInput & { editorId: string; sshHost?: string },
  runtime: EditorTargetRuntime,
  targets: readonly EditorTarget[] = EDITOR_TARGETS,
): Promise<void> {
  if (request.sshHost) {
    await openRemoteEditorTarget({ ...request, sshHost: request.sshHost }, runtime, targets);
    return;
  }
  // Assistant replies name folders like `~/Downloads/x`; expand them before the absolute-path guard.
  const input = {
    ...request,
    workspacePath: runtime.expandHomePath(request.workspacePath),
    filePath: request.filePath === undefined ? undefined : runtime.expandHomePath(request.filePath),
  };
  if (!runtime.isAbsolutePath(input.workspacePath)) {
    throw new Error("Editor target workspace path must be an absolute local path");
  }
  if (!runtime.pathExists(input.workspacePath)) {
    throw new Error(`Path does not exist: ${input.workspacePath}`);
  }
  if (input.filePath) {
    if (!runtime.isAbsolutePath(input.filePath)) {
      throw new Error("Editor target file path must be an absolute local path");
    }
    if (!runtime.pathExists(input.filePath)) {
      throw new Error(`Path does not exist: ${input.filePath}`);
    }
  }

  const target = getEditorTarget(input.editorId, targets);
  if (!(await target.isInstalled(runtime))) {
    const descriptor = await target.describe(runtime);
    throw new Error(`Editor target unavailable: ${descriptor.label}`);
  }
  await target.launch(input, runtime);
}
