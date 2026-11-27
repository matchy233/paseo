import { usePluginInstallations } from "@/plugins/registry";
import { PluginSurfaceView } from "@/plugins/surface-screen";
import { USAGE_PLUGIN_ID, USAGE_PLUGIN_SCREEN_ID } from "./plugin-target";

const IDENTITY = { kind: "surface", id: USAGE_PLUGIN_SCREEN_ID } as const;
const NO_PARAMS = {};

/** Whether the host has the Usage plugin, whose page then stands in for the built-in Usage. */
export function useHasUsagePlugin(serverId: string | null): boolean {
  const installations = usePluginInstallations(USAGE_PLUGIN_ID);
  return serverId !== null && installations.some((plugin) => plugin.serverId === serverId);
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
