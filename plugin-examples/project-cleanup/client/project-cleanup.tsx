import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { usePaseo, useWorkspaces, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Icon, Loading, ScrollView } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import {
  confirmMessage,
  errorMessage,
  plural,
  progressLabel,
  selectedIn,
  selectionState,
  summarizeRemoval,
  tailPath,
  toggleAll,
  toggleId,
  toRows,
  workspaceCountLabel,
  workspaceTotal,
  type ProjectRow,
  type RemovalOutcome,
  type RemovalSummary,
} from "./model";
import { Button, Callout, Checkbox, CountChip, Pill, SelectableRow, SelectAll } from "./parts";
import { createStyles, toneColor, type Styles } from "./styles";

const QUERY_KEY = ["project-cleanup", "projects"];
const NO_ROWS: ProjectRow[] = [];

function byProject(workspace: PluginWorkspaceSnapshot) {
  return workspace.projectId;
}

function useWorkspaceCounts(hostId: string): ReadonlyMap<string, number> {
  const query = useMemo(() => ({ hosts: [hostId], groupBy: byProject }), [hostId]);
  const groups = useWorkspaces(query);
  return useMemo(
    () => new Map(groups.map((group) => [group.key, group.items.length] as const)),
    [groups],
  );
}

interface RowProps {
  readonly row: ProjectRow;
  readonly index: number;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly compact: boolean;
  readonly onToggle: (id: string) => void;
  readonly styles: Styles;
}

function ProjectTableRow({ row, index, checked, disabled, compact, onToggle, styles }: RowProps) {
  const toggle = useCallback(() => onToggle(row.id), [row.id, onToggle]);
  const kind = row.isGit ? "Git" : "No git";
  const kindIcon = row.isGit ? "GitBranch" : "Folder";
  const count = workspaceCountLabel(row.workspaceCount);
  const name = (
    <Text style={styles.body} numberOfLines={1}>
      {row.name}
    </Text>
  );
  const path = (
    <Text style={styles.path} numberOfLines={1}>
      {tailPath(row.path, compact ? 36 : 52)}
    </Text>
  );
  return (
    <SelectableRow
      styles={styles}
      divided={index > 0}
      selected={checked}
      disabled={disabled}
      label={row.name}
      onPress={toggle}
    >
      <View style={styles.checkboxSlot}>
        <Checkbox styles={styles} state={checked ? "all" : "none"} />
      </View>
      {compact ? (
        <View style={styles.stackCell}>
          {name}
          {path}
          <View style={styles.pills}>
            <Pill styles={styles} icon="Layers" label={count} />
            <Pill styles={styles} icon={kindIcon} label={kind} />
          </View>
        </View>
      ) : (
        <>
          <View style={styles.nameCell}>
            {name}
            {path}
          </View>
          <View style={styles.countCell}>
            <Pill styles={styles} icon="Layers" label={count} />
          </View>
          <View style={styles.kindCell}>
            <Pill styles={styles} icon={kindIcon} label={kind} />
          </View>
        </>
      )}
    </SelectableRow>
  );
}

function TableHead({ styles }: { readonly styles: Styles }) {
  return (
    <View style={styles.tableHead}>
      <View style={styles.checkboxSlot} />
      <Text style={styles.headName}>Project</Text>
      <Text style={styles.headCount}>Workspaces</Text>
      <Text style={styles.headKind}>Type</Text>
    </View>
  );
}

function RemovalResult({
  styles,
  theme,
  summary,
  onDismiss,
}: {
  readonly styles: Styles;
  readonly theme: PluginSurfaceProps["theme"];
  readonly summary: RemovalSummary;
  readonly onDismiss: () => void;
}) {
  const failed = summary.failures.length > 0;
  const tone = failed ? "danger" : "success";
  const color = toneColor(theme, tone);
  return (
    <Callout
      styles={styles}
      style={failed ? styles.calloutDanger : styles.calloutSuccess}
      icon={failed ? "TriangleAlert" : "CircleCheck"}
      iconColor={color}
      alert={failed}
      onDismiss={onDismiss}
    >
      {failed ? (
        <>
          <Text style={styles.bodyStrong}>
            Unable to remove {plural(summary.failures.length, "project")}
          </Text>
          <Text style={styles.muted}>
            {summary.removedCount > 0 ? `Removed ${plural(summary.removedCount, "project")}. ` : ""}
            The ones below are still selected, so you can try again.
          </Text>
          <View style={styles.failureList}>
            {summary.failures.map((failure) => (
              <View key={failure.id} style={styles.failureItem}>
                <Text style={styles.body} numberOfLines={1}>
                  {failure.name}
                </Text>
                <Text style={styles.muted}>{failure.message}</Text>
              </View>
            ))}
          </View>
        </>
      ) : (
        <Text style={styles.body}>Removed {plural(summary.removedCount, "project")}</Text>
      )}
    </Callout>
  );
}

export function ProjectCleanup({ theme, layout, host }: PluginSurfaceProps) {
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  const compact = layout.compact;
  const styles = useMemo(() => createStyles(theme, compact), [theme, compact]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState(0);
  const [summary, setSummary] = useState<RemovalSummary | null>(null);

  const projects = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => (await paseo.projects.list()).projects,
  });
  const counts = useWorkspaceCounts(host.id);
  const rows = useMemo(
    () => (projects.data ? toRows(projects.data, counts) : NO_ROWS),
    [projects.data, counts],
  );
  const chosen = useMemo(() => selectedIn(rows, selected), [rows, selected]);
  const state = selectionState(rows.length, chosen.length);

  const remove = useMutation({
    mutationFn: async (targets: readonly ProjectRow[]) => {
      const outcomes: RemovalOutcome[] = [];
      for (const [index, target] of targets.entries()) {
        setProgress(index);
        try {
          await paseo.projects.remove(target.id);
          outcomes.push({ id: target.id, name: target.name, ok: true });
        } catch (error) {
          outcomes.push({ id: target.id, name: target.name, ok: false, error });
        }
      }
      return summarizeRemoval(outcomes);
    },
    onSuccess: (result) => {
      setSummary(result);
      setSelected(new Set(result.failures.map((failure) => failure.id)));
    },
    onSettled: async () => {
      setConfirming(false);
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
  const busy = remove.isPending;

  const toggle = useCallback((id: string) => {
    setConfirming(false);
    setSelected((current) => toggleId(current, id));
  }, []);
  const toggleEvery = useCallback(() => {
    setConfirming(false);
    setSelected(toggleAll(rows, state));
  }, [rows, state]);
  const askToConfirm = useCallback(() => {
    setSummary(null);
    setConfirming(true);
  }, []);
  const cancel = useCallback(() => setConfirming(false), []);
  const confirm = useCallback(() => {
    const ids = new Set(chosen);
    remove.mutate(rows.filter((row) => ids.has(row.id)));
  }, [chosen, remove, rows]);
  const dismissSummary = useCallback(() => setSummary(null), []);
  const { refetch } = projects;
  const retryAction = useMemo(() => ({ label: "Retry", onPress: () => void refetch() }), [refetch]);

  const notice = (
    <Callout styles={styles} style={styles.calloutNeutral} icon="Info" iconColor={styles.mutedIcon}>
      <Text style={styles.muted}>
        Removing a project takes it and its workspaces out of Paseo. Files on disk stay.
      </Text>
    </Callout>
  );

  let body;
  if (projects.isPending) {
    body = (
      <View style={styles.loading}>
        <Loading />
      </View>
    );
  } else if (projects.error) {
    body = (
      <Callout
        styles={styles}
        style={styles.calloutDanger}
        icon="TriangleAlert"
        iconColor={theme.colors.statusDanger}
        alert
        action={retryAction}
      >
        <Text style={styles.bodyStrong}>Unable to load projects</Text>
        <Text style={styles.muted}>{errorMessage(projects.error)}</Text>
      </Callout>
    );
  } else if (rows.length === 0) {
    body = (
      <View style={styles.card}>
        <View style={styles.empty}>
          <Icon name="FolderOpen" size={20} color={styles.mutedIcon} />
          <Text style={styles.body}>No projects yet</Text>
          <Text style={styles.muted}>Projects you add to Paseo show up here</Text>
        </View>
      </View>
    );
  } else {
    body = (
      <View style={styles.card}>
        <View style={styles.toolbar}>
          <SelectAll styles={styles} state={state} disabled={busy} onPress={toggleEvery} />
          <CountChip styles={styles} count={chosen.length} />
          <View style={styles.spacer} />
          {confirming || busy ? null : (
            <Button
              styles={styles}
              tone="danger"
              icon="Trash2"
              label={chosen.length > 0 ? `Remove ${plural(chosen.length, "project")}` : "Remove"}
              disabled={chosen.length === 0}
              onPress={askToConfirm}
            />
          )}
        </View>
        {confirming || busy ? (
          <View style={styles.confirmBar}>
            <View style={styles.confirmText}>
              <Icon name="TriangleAlert" size={16} color={theme.colors.statusDanger} />
              <Text style={styles.confirmLabel}>
                {busy
                  ? progressLabel(progress, chosen.length)
                  : confirmMessage(chosen.length, workspaceTotal(rows, chosen))}
              </Text>
            </View>
            <View style={styles.confirmActions}>
              <Button
                styles={styles}
                tone="neutral"
                label="Cancel"
                disabled={busy}
                onPress={cancel}
              />
              <Button
                styles={styles}
                tone="confirm"
                icon="Trash2"
                label={busy ? "Removing..." : "Remove"}
                disabled={busy}
                onPress={confirm}
              />
            </View>
          </View>
        ) : null}
        {compact ? null : <TableHead styles={styles} />}
        {rows.map((row, index) => (
          <ProjectTableRow
            key={row.id}
            row={row}
            index={index}
            checked={selected.has(row.id)}
            disabled={busy}
            compact={compact}
            onToggle={toggle}
            styles={styles}
          />
        ))}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.headerTitle}>
            <Text accessibilityRole="header" style={styles.title}>
              Projects
            </Text>
            {rows.length > 0 ? <Text style={styles.muted}>{rows.length}</Text> : null}
          </View>
          <Pill styles={styles} icon="Server" label={host.label} />
        </View>
        {notice}
        {summary ? (
          <RemovalResult
            styles={styles}
            theme={theme}
            summary={summary}
            onDismiss={dismissSummary}
          />
        ) : null}
        {body}
      </ScrollView>
    </View>
  );
}
