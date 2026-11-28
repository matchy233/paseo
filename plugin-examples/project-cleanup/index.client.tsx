import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useCallback } from "react";
import { ProjectCleanup } from "./client/project-cleanup";

function CleanupItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const open = useCallback(() => openScreen({ screenId: "main" }), [openScreen]);
  return <SidebarRow icon="FolderX" active={currentScreen?.screenId === "main"} onPress={open} />;
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "main", title: "Remove projects", Component: ProjectCleanup });
  client.addSidebarHeaderItem({ id: "cleanup", title: "Remove projects", Component: CleanupItem });
  return () => {};
}
