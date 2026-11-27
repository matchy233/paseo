import { usePluginInstallations } from "@/plugins/registry";
import { PluginSurfaceView } from "@/plugins/surface-screen";
import { resolveUsagePluginTarget, USAGE_PLUGIN_ID, USAGE_PLUGIN_SCREEN_ID } from "./plugin-target";

const IDENTITY = { kind: "surface", id: USAGE_PLUGIN_SCREEN_ID } as const;
const NO_PARAMS = {};

/**
 * The host whose Usage plugin page to show: the preferred host if it has the plugin, else the
 * first host that does. Null when no host has it.
 */
export function useUsagePluginServerId(preferredServerId: string | null): string | null {
  const installations = usePluginInstallations(USAGE_PLUGIN_ID);
  return resolveUsagePluginTarget(installations, preferredServerId)?.serverId ?? null;
}

/** The Usage plugin's page on a host. It fills its parent and scrolls on its own. */
export function PluginUsageSurface({ serverId, focused }: { serverId: string; focused: boolean }) {
  return (
    <PluginSurfaceView
      serverId={serverId}
      pluginId={USAGE_PLUGIN_ID}
      identity={IDENTITY}
      params={NO_PARAMS}
      focused={focused}
    />
  );
}
