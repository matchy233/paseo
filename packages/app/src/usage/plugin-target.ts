/**
 * The plugin whose Usage page the sidebar's Usage entries and the Usage settings page show instead
 * of the built-in Usage.
 * This fork points them at the Token Tally plugin; with it not installed they open the modal.
 */
export const USAGE_PLUGIN_ID = "token-tally";
export const USAGE_PLUGIN_SCREEN_ID = "usage";

export interface UsagePluginTarget {
  serverId: string;
}

/** The host to open the plugin on: the one the user is on if it has the plugin, else the first. */
export function resolveUsagePluginTarget(
  installations: readonly UsagePluginTarget[],
  activeServerId: string | null,
): UsagePluginTarget | null {
  const onActiveHost = installations.find((plugin) => plugin.serverId === activeServerId);
  const target = onActiveHost ?? installations[0];
  return target ? { serverId: target.serverId } : null;
}
