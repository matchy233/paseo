import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AdaptiveModalSheet, SheetHeaderSubtitle } from "@/components/adaptive-modal-sheet";
import { builtinSidebarNavLabelKey } from "@/sidebar-nav/model";
import { useHostUsageWithControls } from "./controls";
import { getHostPickerLabel } from "@/components/hosts/host-picker";
import { hasHostChoice, useUsageHostSelection } from "./hosts";
import { UsageBody, UsageMessage } from "./usage-section";

interface UsageModalProps {
  visible: boolean;
  onClose: () => void;
  onDismiss: () => void;
}

/**
 * Usage over the current screen: a dialog on wide layouts, a bottom sheet on compact ones. It
 * shows the usage host's reports with pins, and Refresh all and Settings in its title row. With more
 * than one host, the host shown is the title's subtitle, and Settings is where it is picked.
 */
export function UsageModal({ visible, onClose, onDismiss }: UsageModalProps) {
  const { t } = useTranslation();
  const { serverId, connectedHosts, select } = useUsageHostSelection();
  const hostSelection = useMemo(
    () => (serverId ? { hosts: connectedHosts, serverId, onSelect: select } : undefined),
    [connectedHosts, select, serverId],
  );
  const { view, display, refresh, controls, openOptions } = useHostUsageWithControls(hostSelection);
  const hostLabel = hasHostChoice(hostSelection)
    ? getHostPickerLabel(hostSelection.hosts, hostSelection.serverId)
    : undefined;
  const title = t(builtinSidebarNavLabelKey("usage"));
  const header = useMemo(
    () => ({
      title,
      titleTestID: "usage-modal-title",
      subtitle: hostLabel ? (
        <SheetHeaderSubtitle text={hostLabel} testID="usage-modal-host" />
      ) : undefined,
      actions: controls,
    }),
    [controls, hostLabel, title],
  );
  return (
    <AdaptiveModalSheet
      header={header}
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      desktopMaxWidth={640}
      contextBridge={null}
      testID="usage-modal"
    >
      <View testID="usage-modal-body">
        {/* Remounting the sheet on a connection change dismisses it. Key only the host's cards. */}
        {serverId ? (
          <View key={serverId} testID={`usage-host-${serverId}`}>
            <UsageBody
              serverId={serverId}
              view={view}
              display={display}
              onRefresh={refresh}
              onOpenSources={openOptions}
            />
          </View>
        ) : (
          <UsageMessage text={t("providerUsage.noHosts")} />
        )}
      </View>
    </AdaptiveModalSheet>
  );
}
