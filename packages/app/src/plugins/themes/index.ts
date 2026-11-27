import type { PluginMessage } from "@getpaseo/plugin/client";
import { isPluginMessage } from "@getpaseo/plugin/client/host";
import { useMemo } from "react";
import { z } from "zod";
import type { PluginSystemThemeContribution, PluginThemeContribution } from "../types";
import { useHostFeatureMap } from "@/runtime/host-features";
import {
  buildDarkSemanticColors,
  buildDarkTheme,
  buildLightSemanticColors,
  buildLightTheme,
  darkTheme,
  lightTheme,
  type Theme,
} from "@/styles/theme";
import {
  deriveNeutralFills,
  deriveTertiaryText,
  deriveSurfaceStates,
  deriveSidebarStateText,
} from "@/styles/derive-colors";
import {
  getPreferredPluginContributionHost,
  rememberPluginContributionHost,
} from "../contribution-host";
import { useInstalledPlugins } from "../registry";
import type { InstalledPlugin } from "../types";

const hexColorSchema = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, "Must be a hex color");

const colorsSchema = z.strictObject({
  background: hexColorSchema,
  foreground: hexColorSchema,
  raised: hexColorSchema,
  control: hexColorSchema,
  border: hexColorSchema,
  accent: hexColorSchema.optional(),
  mutedForeground: hexColorSchema,
  ring: hexColorSchema,
  sidebar: hexColorSchema.optional(),
  sidebarHover: hexColorSchema.optional(),
  sidebarSelected: hexColorSchema.optional(),
  surface3: hexColorSchema.optional(),
  surface4: hexColorSchema.optional(),
  foregroundExtraMuted: hexColorSchema.optional(),
});

const nameSchema = z.union([
  z.string().trim().min(1).max(60),
  z.custom<PluginMessage>(isPluginMessage),
]);

const contributionSchema: z.ZodType<PluginThemeContribution | PluginSystemThemeContribution> =
  z.discriminatedUnion("appearance", [
    z.strictObject({
      id: z.string(),
      name: nameSchema,
      appearance: z.literal("light"),
      colors: colorsSchema,
    }),
    z.strictObject({
      id: z.string(),
      name: nameSchema,
      appearance: z.literal("dark"),
      colors: colorsSchema,
    }),
    z.strictObject({
      id: z.string(),
      name: nameSchema,
      appearance: z.literal("system"),
      light: colorsSchema,
      dark: colorsSchema,
    }),
  ]);

/** A theme that follows the OS: `light` while the system is light, `dark` while it is dark. */
export interface SystemThemePair {
  light: Theme;
  dark: Theme;
}

export interface PluginThemeOption {
  id: string;
  serverId: string;
  name: string;
  swatch: string;
  theme: Theme | SystemThemePair;
}

interface PluginThemeTarget {
  serverId: string;
  contribution: PluginThemeContribution | PluginSystemThemeContribution;
  plugin: InstalledPlugin;
}

export function parsePluginThemeContribution(
  value: unknown,
): PluginThemeContribution | PluginSystemThemeContribution {
  return contributionSchema.parse(value);
}

function buildDarkPluginTheme(colors: PluginThemeContribution["colors"]): Theme {
  const accent = colors.accent ?? colors.foreground;
  const fills = deriveNeutralFills(colors.background, colors.foreground, "dark");
  const sidebar = colors.sidebar ?? colors.background;
  const states = deriveSurfaceStates(sidebar, colors.foreground, "dark");
  const hover = colors.sidebarHover ?? states.hover;
  const selected = colors.sidebarSelected ?? states.selected;
  const tertiary =
    colors.foregroundExtraMuted ?? deriveTertiaryText(colors.mutedForeground, colors.background);
  return buildDarkTheme(
    buildDarkSemanticColors({
      surface0: colors.background,
      surface1: colors.raised,
      surface2: colors.control,
      surface3: colors.surface3 ?? fills.surface3,
      surface4: colors.surface4 ?? fills.surface4,
      surfaceSidebar: sidebar,
      surfaceSidebarHover: hover,
      surfaceSidebarSelected: selected,
      foregroundSidebarHover:
        colors.foregroundExtraMuted ?? deriveSidebarStateText(tertiary, hover, colors.foreground),
      foregroundSidebarSelected:
        colors.foregroundExtraMuted ??
        deriveSidebarStateText(tertiary, selected, colors.foreground),
      foreground: colors.foreground,
      foregroundMuted: colors.mutedForeground,
      foregroundExtraMuted: tertiary,
      border: colors.border,
      borderAccent: colors.border,
      accent,
      accentBright: accent,
      accentForeground: colors.background,
      destructive: darkTheme.colors.destructive,
      terminalBlack: colors.control,
      terminalBrightBlack: colors.ring,
      ring: colors.ring,
    }),
  );
}

function buildLightPluginTheme(colors: PluginThemeContribution["colors"]): Theme {
  const accent = colors.accent ?? colors.foreground;
  const fills = deriveNeutralFills(colors.background, colors.foreground, "light");
  const sidebar = colors.sidebar ?? colors.control;
  const states = deriveSurfaceStates(sidebar, colors.foreground, "light");
  const hover = colors.sidebarHover ?? states.hover;
  const selected = colors.sidebarSelected ?? states.selected;
  const tertiary =
    colors.foregroundExtraMuted ?? deriveTertiaryText(colors.mutedForeground, colors.background);
  return buildLightTheme(
    buildLightSemanticColors({
      surface0: colors.background,
      surface1: colors.raised,
      surface2: colors.control,
      surface3: colors.surface3 ?? fills.surface3,
      surface4: colors.surface4 ?? fills.surface4,
      surfaceSidebar: sidebar,
      surfaceSidebarHover: hover,
      surfaceSidebarSelected: selected,
      foregroundSidebarHover:
        colors.foregroundExtraMuted ?? deriveSidebarStateText(tertiary, hover, colors.foreground),
      foregroundSidebarSelected:
        colors.foregroundExtraMuted ??
        deriveSidebarStateText(tertiary, selected, colors.foreground),
      foreground: colors.foreground,
      foregroundMuted: colors.mutedForeground,
      foregroundExtraMuted: tertiary,
      border: colors.border,
      borderAccent: colors.border,
      accent,
      accentBright: accent,
      accentForeground: colors.background,
      primary: colors.foreground,
      primaryForeground: colors.background,
      destructive: lightTheme.colors.destructive,
      terminalBlack: colors.foreground,
      terminalBrightBlack: colors.ring,
      ring: colors.ring,
    }),
  );
}

export function buildPluginTheme(contribution: PluginThemeContribution): Theme {
  return contribution.appearance === "light"
    ? buildLightPluginTheme(contribution.colors)
    : buildDarkPluginTheme(contribution.colors);
}

function buildOptionTheme(
  contribution: PluginThemeContribution | PluginSystemThemeContribution,
): Theme | SystemThemePair {
  if (contribution.appearance !== "system") return buildPluginTheme(contribution);
  return {
    light: buildLightPluginTheme(contribution.light),
    dark: buildDarkPluginTheme(contribution.dark),
  };
}

function swatchOf(contribution: PluginThemeContribution | PluginSystemThemeContribution): string {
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

function selectTarget(id: string, targets: PluginThemeTarget[]): PluginThemeTarget {
  const preferredHost = getPreferredPluginContributionHost(id);
  return targets.find((target) => target.serverId === preferredHost) ?? targets[0];
}

export function collectPluginThemes(
  plugins: InstalledPlugin[],
  supportedHosts: ReadonlySet<string>,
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
    const target = selectTarget(id, targets);
    return {
      id,
      serverId: target.serverId,
      name: target.plugin.i18n.resolve(target.contribution.name, target.plugin.locale),
      swatch: swatchOf(target.contribution),
      theme: buildOptionTheme(target.contribution),
    };
  });
}

export function rememberPluginThemeHost(option: PluginThemeOption): void {
  rememberPluginContributionHost(option.id, option.serverId);
}

function supportedThemeHosts(support: ReadonlyMap<string, boolean>): Set<string> {
  const serverIds = new Set<string>();
  for (const [serverId, supported] of support) {
    if (supported) serverIds.add(serverId);
  }
  return serverIds;
}

export function usePluginThemeCatalog(): PluginThemeOption[] {
  const plugins = useInstalledPlugins();
  const serverIds = useMemo(
    () => [...new Set(plugins.map((plugin) => plugin.serverId))],
    [plugins],
  );
  // COMPAT(pluginThemes): added in v0.5.0, remove gate after 2027-08-20.
  const support = useHostFeatureMap(serverIds, "pluginThemes");
  return useMemo(
    () => collectPluginThemes(plugins, supportedThemeHosts(support)),
    [plugins, support],
  );
}
