import type { DraggableListHandleProps, DraggableListProps } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo } from "react";
import type * as Shared from "@/components/draggable-list";
import type { DraggableRenderItemInfo } from "@/components/draggable-list.types";

// FORK(plugin-draggable-list): Paseo's reorderable list for plugin screens. Loaded at render
// time, as ScrollView is, because plugin evaluation can run before the native UI is ready.
export function DraggableList<Item>({
  data,
  keyExtractor,
  renderItem,
  onDragEnd,
  testID,
}: DraggableListProps<Item>) {
  const { DraggableList: HostList } = require("../../components/draggable-list") as typeof Shared;
  const rows = useMemo(() => [...data], [data]);
  const renderRow = useCallback(
    ({ item, index, isActive }: DraggableRenderItemInfo<Item>) =>
      renderItem({ item, index, isActive }),
    [renderItem],
  );
  return (
    <HostList
      data={rows}
      keyExtractor={keyExtractor}
      renderItem={renderRow}
      onDragEnd={onDragEnd}
      scrollEnabled={false}
      useDragHandle
      testID={testID}
    />
  );
}

export function DraggableListHandle(props: DraggableListHandleProps) {
  const { DraggableListHandle: HostHandle } =
    require("../../components/draggable-list") as typeof Shared;
  return <HostHandle {...props} />;
}
