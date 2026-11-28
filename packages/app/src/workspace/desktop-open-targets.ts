import { useQuery } from "@tanstack/react-query";
import { getDesktopHost, type DesktopEditorBridge } from "@/desktop/host";

export type DesktopOpenTargetKind = "editor" | "file-manager";
export type DesktopOpenTargetIcon =
  | { kind: "image"; dataUrl: string }
  | { kind: "symbol"; name: "folder" | "terminal" };

export interface DesktopOpenTarget {
  id: string;
  label: string;
  kind: DesktopOpenTargetKind;
  icon: DesktopOpenTargetIcon;
}

export interface OpenDesktopTargetInput {
  editorId: string;
  workspacePath: string;
  sshHost?: string;
  filePath?: string;
  line?: number;
  column?: number;
}

interface AvailableDesktopEditorBridge {
  listTargets: NonNullable<DesktopEditorBridge["listTargets"]>;
  openTarget: NonNullable<DesktopEditorBridge["openTarget"]>;
}

interface SelectDesktopOpenTargetsInput {
  canListTargets: boolean;
  targets: DesktopOpenTarget[] | undefined;
}

export function selectDesktopOpenTargets({
  canListTargets,
  targets,
}: SelectDesktopOpenTargetsInput): DesktopOpenTarget[] {
  if (!canListTargets) {
    return [];
  }
  return targets ?? [];
}

function getDesktopEditorBridge(): AvailableDesktopEditorBridge | null {
  const bridge = getDesktopHost()?.editor;
  if (!bridge?.listTargets || !bridge.openTarget) {
    return null;
  }
  return {
    listTargets: bridge.listTargets,
    openTarget: bridge.openTarget,
  };
}

export function hasDesktopOpenTargetsBridge(): boolean {
  return getDesktopEditorBridge() !== null;
}

export async function listDesktopOpenTargets(
  input: { workspacePath?: string; remote?: boolean } = {},
): Promise<DesktopOpenTarget[]> {
  const bridge = getDesktopEditorBridge();
  if (!bridge) {
    return [];
  }
  return await bridge.listTargets(input);
}

export async function openDesktopTarget(input: OpenDesktopTargetInput): Promise<void> {
  const bridge = getDesktopEditorBridge();
  if (!bridge) {
    throw new Error("Desktop editor bridge is unavailable");
  }
  await bridge.openTarget(input);
}

// COMPAT(desktopOpenDefaultApp): added in v0.18.0, remove the check after 2027-05-27.
export function hasDesktopDefaultAppBridge(): boolean {
  return Boolean(getDesktopHost()?.editor?.openDefaultApp);
}

export async function openInDesktopDefaultApp(path: string): Promise<void> {
  const openDefaultApp = getDesktopHost()?.editor?.openDefaultApp;
  if (!openDefaultApp) {
    throw new Error("Desktop editor bridge is unavailable");
  }
  await openDefaultApp({ path });
}

function listInput(input: { isRemote: boolean; workspacePath: string }) {
  if (input.isRemote) return { remote: true };
  return input.workspacePath ? { workspacePath: input.workspacePath } : {};
}

/**
 * Pass `workspacePath` whenever it is known. Project-specific targets such as
 * Xcode are only listed for workspaces they can actually open, so callers that
 * omit it get the workspace-agnostic targets only.
 */
export function useDesktopOpenTargets(input: {
  isLocalExecution: boolean;
  workspacePath?: string;
}) {
  const hasBridge = hasDesktopOpenTargetsBridge();
  // Remote workspaces list SSH-capable editors even before the host has an SSH destination,
  // so the Open button can offer to set one.
  const isRemote = !input.isLocalExecution;
  const canListTargets = hasBridge;
  const workspacePath = input.workspacePath?.trim() ?? "";
  const query = useQuery({
    queryKey: ["desktop-open-targets", workspacePath, isRemote],
    enabled: canListTargets,
    staleTime: 60_000,
    retry: false,
    queryFn: () => listDesktopOpenTargets(listInput({ isRemote, workspacePath })),
  });
  const targets = selectDesktopOpenTargets({
    canListTargets,
    targets: query.data,
  });

  return {
    targets,
    isAvailable: canListTargets,
  };
}
