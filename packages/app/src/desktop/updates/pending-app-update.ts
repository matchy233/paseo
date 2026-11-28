import type { DesktopAppUpdateStatus } from "./desktop-app-updater";
import type { DesktopAppUpdateCheckResult } from "./desktop-updates";

export interface PendingAppUpdate {
  current: string | null;
  latest: string;
}

export function resolvePendingAppUpdate(
  status: DesktopAppUpdateStatus,
  availableUpdate: DesktopAppUpdateCheckResult | null,
): PendingAppUpdate | null {
  if (status !== "available" || !availableUpdate?.latestVersion) return null;
  return { current: availableUpdate.currentVersion, latest: availableUpdate.latestVersion };
}
