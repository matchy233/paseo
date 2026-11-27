import { useMemo } from "react";
import { useWindowDimensions, View } from "react-native";
import { useIsFocused } from "expo-router/react-navigation";
import { useInstalledPlugin } from "@/plugins/registry";
import { settingsStyles } from "@/styles/settings";
import { USAGE_PLUGIN_ID } from "./plugin-target";
import { PluginUsageSurface } from "./plugin-usage-surface";

const MIN_HEIGHT = 480;
const MAX_HEIGHT = 960;

/**
 * The Usage plugin's page in a card on a host's Usage settings page, the same page the sidebar's
 * Usage entries open. Nothing when the host does not have the plugin installed. The page scrolls
 * inside the card, so the card takes most of the window height.
 */
export function PluginUsagePanel({ serverId }: { serverId: string }) {
  const plugin = useInstalledPlugin(serverId, USAGE_PLUGIN_ID);
  const focused = useIsFocused();
  const { height: windowHeight } = useWindowDimensions();
  const height = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(windowHeight * 0.75)));
  const style = useMemo(() => [settingsStyles.section, settingsStyles.card, { height }], [height]);
  if (!plugin) return null;
  return (
    <View style={style} testID="plugin-usage-panel">
      <PluginUsageSurface serverId={serverId} focused={focused} />
    </View>
  );
}
