import { usePaseo, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

const QUERY_KEY = ["project-cleanup", "projects"];

interface ProjectRowProps {
  id: string;
  name: string;
  path: string;
  checked: boolean;
  onToggle: (id: string) => void;
  styles: ReturnType<typeof createStyles>;
}

function createStyles(theme: PluginSurfaceProps["theme"], compact: boolean) {
  return {
    root: {
      flex: 1,
      padding: compact ? 16 : 24,
      gap: 12,
      backgroundColor: theme.colors.surface0,
    },
    text: { color: theme.colors.foreground },
    muted: { color: theme.colors.foregroundMuted, fontSize: 12 },
    row: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 10,
      paddingVertical: 8,
    },
    box: {
      width: 18,
      height: 18,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: theme.colors.foregroundMuted,
    },
    boxOn: { backgroundColor: theme.colors.foreground },
    bar: { flexDirection: "row" as const, gap: 16, alignItems: "center" as const },
  };
}

function ProjectRow({ id, name, path, checked, onToggle, styles }: ProjectRowProps) {
  const toggle = useCallback(() => onToggle(id), [id, onToggle]);
  const state = useMemo(() => ({ checked }), [checked]);
  const boxStyle = useMemo(
    () => (checked ? [styles.box, styles.boxOn] : styles.box),
    [checked, styles],
  );
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={state}
      style={styles.row}
      onPress={toggle}
    >
      <View style={boxStyle} />
      <View>
        <Text style={styles.text}>{name}</Text>
        <Text style={styles.muted}>{path}</Text>
      </View>
    </Pressable>
  );
}

function removeLabel(pending: boolean, confirming: boolean, count: number): string {
  if (pending) return "Removing…";
  if (confirming) return `Confirm: remove ${count}`;
  return "Remove";
}

export function ProjectCleanup({ theme, layout }: PluginSurfaceProps) {
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const styles = useMemo(() => createStyles(theme, layout.compact), [theme, layout.compact]);

  const projects = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => (await paseo.projects.list()).projects,
  });

  const remove = useMutation({
    mutationFn: async (ids: string[]) => {
      const failures: string[] = [];
      for (const id of ids) {
        try {
          await paseo.projects.remove(id);
        } catch (error) {
          failures.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (failures.length > 0) throw new Error(failures.join("\n"));
    },
    onSettled: async () => {
      setConfirming(false);
      setSelected(new Set());
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });

  const list = useMemo(() => projects.data ?? [], [projects.data]);
  const allSelected = list.length > 0 && selected.size === list.length;

  const toggle = useCallback((id: string) => {
    setConfirming(false);
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleAll = useCallback(() => {
    setConfirming(false);
    setSelected(allSelected ? new Set() : new Set(list.map((project) => project.projectId)));
  }, [allSelected, list]);
  const removePressed = useCallback(() => {
    if (confirming) remove.mutate([...selected]);
    else setConfirming(true);
  }, [confirming, remove, selected]);
  const cancel = useCallback(() => setConfirming(false), []);

  return (
    <View style={styles.root}>
      <View style={styles.bar}>
        <Text style={styles.text}>{selected.size} selected</Text>
        <Pressable accessibilityRole="button" onPress={toggleAll}>
          <Text style={styles.text}>{allSelected ? "Clear" : "Select all"}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={selected.size === 0 || remove.isPending}
          onPress={removePressed}
        >
          <Text style={styles.text}>
            {removeLabel(remove.isPending, confirming, selected.size)}
          </Text>
        </Pressable>
        {confirming && !remove.isPending ? (
          <Pressable accessibilityRole="button" onPress={cancel}>
            <Text style={styles.text}>Cancel</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.muted}>
        Removing a project also removes its workspaces from Paseo. Files on disk stay.
      </Text>
      {remove.error ? <Text style={styles.text}>{remove.error.message}</Text> : null}
      {projects.error ? <Text style={styles.text}>{projects.error.message}</Text> : null}
      <ScrollView>
        {list.map((project) => (
          <ProjectRow
            key={project.projectId}
            id={project.projectId}
            name={project.projectCustomName ?? project.projectDisplayName}
            path={project.projectRootPath}
            checked={selected.has(project.projectId)}
            onToggle={toggle}
            styles={styles}
          />
        ))}
      </ScrollView>
    </View>
  );
}
