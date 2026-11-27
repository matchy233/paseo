import { PluginSurfaceView } from "@/plugins/surface-screen";
import { USAGE_PLUGIN_ID, USAGE_PLUGIN_SCREEN_ID } from "./plugin-target";

const IDENTITY = { kind: "surface", id: USAGE_PLUGIN_SCREEN_ID } as const;
const NO_PARAMS = {};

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
