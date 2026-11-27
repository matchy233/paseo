import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { PluginSurfaceView } from "@/plugins/surface-screen";
import { USAGE_PLUGIN_ID, USAGE_PLUGIN_SCREEN_ID } from "./plugin-target";

const IDENTITY = { kind: "surface", id: USAGE_PLUGIN_SCREEN_ID } as const;
const NO_PARAMS = {};
const BODY_STYLE = { flex: 1 } as const;

/**
 * The Usage plugin's page in a dialog over the current screen, with the dialog backdrop. The page
 * draws its own title and controls, so the sheet has no header and floats its close button.
 */
export function PluginUsageModal({
  serverId,
  visible,
  onClose,
  onDismiss,
}: {
  serverId: string;
  visible: boolean;
  onClose: () => void;
  onDismiss: () => void;
}) {
  return (
    <AdaptiveModalSheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      testID="plugin-usage-modal"
      snapPoints={["90%"]}
      desktopMaxWidth={1120}
      desktopHeight="88%"
      scrollable={false}
      bodyStyle={BODY_STYLE}
    >
      <PluginSurfaceView
        serverId={serverId}
        pluginId={USAGE_PLUGIN_ID}
        identity={IDENTITY}
        params={NO_PARAMS}
        focused={visible}
      />
    </AdaptiveModalSheet>
  );
}
