import { useMemo } from "react";
import type { PluginThemeContribution } from "@getpaseo/plugin";
import { useHostFeatureMap } from "@/runtime/host-features";
import type { Theme } from "@/styles/theme";
import {
  getPreferredPluginContributionHost,
  rememberPluginContributionHost,
} from "../contribution-host";
import { useInstalledPlugins } from "../registry";
import type {
  InstalledPlugin,
  PluginThemeContribution as PluginTextThemeContribution,
  PluginSystemThemeContribution as PluginTextSystemThemeContribution,
} from "../types";
import { buildPluginTheme, type PluginThemeSnapshot } from "./palette";

export interface SystemThemePair {
  light: Theme;
  dark: Theme;
}

type StoredThemeContribution = PluginThemeSnapshot["contribution"];

export interface PluginThemeOption {
  id: string;
  serverId: string;
  name: string;
  swatch: string;
  contribution: StoredThemeContribution;
  theme: Theme | SystemThemePair;
}

interface PluginThemeTarget {
  serverId: string;
  contribution: PluginTextThemeContribution | PluginTextSystemThemeContribution;
  plugin: InstalledPlugin;
}

function selectTarget(
  id: string,
  targets: PluginThemeTarget[],
  preferredHost?: Pick<PluginThemeSnapshot, "id" | "serverId"> | null,
): PluginThemeTarget {
  const preferredServerId =
    (preferredHost?.id === id ? preferredHost.serverId : null) ??
    getPreferredPluginContributionHost(id);
  return targets.find((target) => target.serverId === preferredServerId) ?? targets[0];
}

export function collectPluginThemes(
  plugins: InstalledPlugin[],
  supportedHosts: ReadonlySet<string>,
  preferredHost?: Pick<PluginThemeSnapshot, "id" | "serverId"> | null,
): PluginThemeOption[] {
  const targetsById = new Map<string, PluginThemeTarget[]>();
  for (const plugin of plugins) {
    if (!supportedHosts.has(plugin.serverId)) continue;
    for (const contribution of plugin.themes) {
      const id = `${plugin.id}/theme/${contribution.id}`;
      const target = { serverId: plugin.serverId, contribution, plugin };
      const targets = targetsById.get(id);
      if (targets) targets.push(target);
      else targetsById.set(id, [target]);
    }
  }

  return [...targetsById].map(([id, targets]) => {
    const target = selectTarget(id, targets, preferredHost);
    const { contribution, plugin } = target;
    return pluginThemeOption({
      id,
      serverId: target.serverId,
      contribution: {
        ...contribution,
        name: plugin.i18n.resolve(contribution.name, plugin.locale),
      },
    });
  });
}

/** Builds the option a picker lists, from a live contribution or from a stored snapshot. */
export function pluginThemeOption(source: PluginThemeSnapshot): PluginThemeOption {
  const { id, serverId, contribution } = source;
  return {
    id,
    serverId,
    name: contribution.name,
    swatch: swatchOf(contribution),
    contribution,
    theme: buildOptionTheme(contribution),
  };
}

function buildOptionTheme(contribution: StoredThemeContribution): Theme | SystemThemePair {
  if (contribution.appearance !== "system") return buildPluginTheme(contribution);
  return {
    light: buildPluginTheme({
      id: contribution.id,
      name: contribution.name,
      appearance: "light",
      colors: contribution.light,
    }),
    dark: buildPluginTheme({
      id: contribution.id,
      name: contribution.name,
      appearance: "dark",
      colors: contribution.dark,
    }),
  };
}

function swatchOf(contribution: StoredThemeContribution): string {
  return contribution.appearance === "system"
    ? contribution.light.background
    : contribution.colors.background;
}

export function isSystemThemePair(theme: Theme | SystemThemePair): theme is SystemThemePair {
  return "light" in theme && "dark" in theme;
}

/** The theme to paint now: a system pair picks the OS scheme, a fixed theme ignores it. */
export function resolvePluginTheme(
  option: Pick<PluginThemeOption, "theme">,
  scheme: "light" | "dark",
): Theme {
  return isSystemThemePair(option.theme) ? option.theme[scheme] : option.theme;
}

interface ContributedThemeSelection {
  /** The catalog option `pluginThemeId` names, once a host has contributed it. */
  selected: PluginThemeOption | null;
  /** The snapshot to keep in app settings; the stored object itself while it still holds. */
  snapshot: PluginThemeSnapshot | null;
}

/**
 * Plugin themes only exist once a host's plugin catalog has loaded, which takes seconds on a slow
 * connection and starts over after every reconnect. Until then the stored snapshot stands in for
 * the selected theme. It is dropped when the host that contributed it reaches `"ready"` without
 * the theme (including hosts where plugins are disabled), or once the host registry has hydrated
 * without that host, so an offline or reconnecting host keeps it. Another host contributing the
 * same id first does not replace it either: that host's palette can differ.
 */
export function resolveContributedTheme(input: {
  pluginThemeId: string | null;
  options: readonly PluginThemeOption[];
  stored: PluginThemeSnapshot | null;
  storedHostReady: boolean;
  storedHostRemoved: boolean;
}): ContributedThemeSelection {
  const { pluginThemeId, options, stored, storedHostReady, storedHostRemoved } = input;
  const selected = options.find((option) => option.id === pluginThemeId) ?? null;
  const storedHostPending =
    stored !== null && stored.id === pluginThemeId && !storedHostReady && !storedHostRemoved;
  if (selected && storedHostPending && selected.serverId !== stored.serverId) {
    return { selected: null, snapshot: stored };
  }
  if (selected) {
    const current =
      stored?.id === selected.id &&
      stored.serverId === selected.serverId &&
      samePalette(stored.contribution, selected.contribution);
    return { selected, snapshot: current ? stored : snapshotPluginTheme(selected) };
  }
  return { selected: null, snapshot: storedHostPending ? stored : null };
}

export function snapshotPluginTheme(option: PluginThemeOption): PluginThemeSnapshot {
  return { id: option.id, serverId: option.serverId, contribution: option.contribution };
}

function samePalette(left: StoredThemeContribution, right: StoredThemeContribution): boolean {
  if (left.id !== right.id || left.name !== right.name || left.appearance !== right.appearance) {
    return false;
  }
  if (left.appearance === "system" && right.appearance === "system") {
    return sameColors(left.light, right.light) && sameColors(left.dark, right.dark);
  }
  return (
    left.appearance !== "system" &&
    right.appearance !== "system" &&
    sameColors(left.colors, right.colors)
  );
}

function sameColors(
  left: PluginThemeContribution["colors"],
  right: PluginThemeContribution["colors"],
): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every(
    (key) => left[key as keyof typeof left] === right[key as keyof typeof right],
  );
}

/** Makes the catalog prefer this theme's host when several hosts contribute the same id. */
export function rememberPluginThemeHost(theme: Pick<PluginThemeSnapshot, "id" | "serverId">): void {
  rememberPluginContributionHost(theme.id, theme.serverId);
}

function supportedThemeHosts(support: ReadonlyMap<string, boolean>): Set<string> {
  const serverIds = new Set<string>();
  for (const [serverId, supported] of support) {
    if (supported) serverIds.add(serverId);
  }
  return serverIds;
}

export function usePluginThemeCatalog(
  preferredHost?: Pick<PluginThemeSnapshot, "id" | "serverId"> | null,
): PluginThemeOption[] {
  const plugins = useInstalledPlugins();
  const serverIds = useMemo(
    () => [...new Set(plugins.map((plugin) => plugin.serverId))],
    [plugins],
  );
  // COMPAT(pluginThemes): added in v0.5.0, remove gate after 2027-08-20.
  const support = useHostFeatureMap(serverIds, "pluginThemes");
  const preferredId = preferredHost?.id ?? null;
  const preferredServerId = preferredHost?.serverId ?? null;
  return useMemo(
    () =>
      collectPluginThemes(
        plugins,
        supportedThemeHosts(support),
        preferredId && preferredServerId ? { id: preferredId, serverId: preferredServerId } : null,
      ),
    [plugins, preferredId, preferredServerId, support],
  );
}
