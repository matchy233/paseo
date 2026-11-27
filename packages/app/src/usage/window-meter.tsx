import { useCallback, useMemo, useState, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Svg, { Path } from "react-native-svg";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { Theme } from "@/styles/theme";
import { barColor, hatchPath, paceMark, type BarColor, type PaceMark } from "./bar-style";
import { clampPct } from "./format";
import type { UsageTone } from "./types";

const BAR_HEIGHT = 14;
const BAR_RADIUS = 5;
const FILL_OPACITY = 0.35;
const HATCH_OPACITY = 0.2;
const CANVAS_STEP = 32;
const TICK_WIDTH = 2;

type ThemeColor = Extract<BarColor, { theme: unknown }>["theme"];

/** Paseo rounds the hatch canvas up so a resize rarely needs a new path. */
function hatchCanvasSide(width: number): number {
  return Math.ceil(Math.max(width, BAR_HEIGHT, 1) / CANVAS_STEP) * CANVAS_STEP;
}

const ThemedPath = withUnistyles(Path);

const THEME_STROKES: Record<ThemeColor, (theme: Theme) => { stroke: string }> = {
  ink: (theme) => ({ stroke: theme.colors.foreground }),
  success: (theme) => ({ stroke: theme.colors.statusSuccess }),
  warning: (theme) => ({ stroke: theme.colors.statusWarning }),
  danger: (theme) => ({ stroke: theme.colors.statusDanger }),
};

function HatchStripes({ color, side }: { color: BarColor; side: number }) {
  const d = useMemo(() => hatchPath(side, BAR_HEIGHT), [side]);
  if ("hex" in color) {
    return <Path d={d} stroke={color.hex} strokeWidth={1} fill="none" />;
  }
  return <ThemedPath d={d} uniProps={THEME_STROKES[color.theme]} strokeWidth={1} fill="none" />;
}

function Hatch({ color, width, percent }: { color: BarColor; width: number; percent: number }) {
  const side = hatchCanvasSide((percent / 100) * width);
  return (
    <View style={[styles.hatch, { width: `${percent}%` }]}>
      <Svg width={side} height={BAR_HEIGHT} style={styles.hatchCanvas}>
        <HatchStripes color={color} side={side} />
      </Svg>
    </View>
  );
}

/** The track's tinted fill and the hatched area the window refills into. */
function Layers({ color, width, percent }: { color: BarColor; width: number; percent: number }) {
  styles.useVariants({ tint: "theme" in color ? color.theme : "hex" });
  const hatchPercent = 100 - percent;
  const fillStyle = useMemo(
    () => [
      styles.fill,
      "hex" in color ? { backgroundColor: color.hex } : null,
      { width: `${percent}%` as const },
    ],
    [color, percent],
  );
  return (
    <View style={[styles.layers, { width }]}>
      <View style={fillStyle} />
      {hatchPercent > 0 ? <Hatch color={color} width={width} percent={hatchPercent} /> : null}
    </View>
  );
}

/** Cuts a transparent slot around the pace tick by drawing the layers on either side of it. */
function Gapped({
  mark,
  width,
  children,
}: {
  mark: PaceMark | null;
  width: number;
  children: ReactNode;
}) {
  if (!mark) return <View style={[styles.slice, { left: 0, width }]}>{children}</View>;
  return (
    <>
      <View style={[styles.slice, { left: 0, width: mark.gapStart }]}>{children}</View>
      <View style={[styles.slice, { left: mark.gapEnd, right: 0 }]}>
        <View style={[styles.sliceContent, { left: -mark.gapEnd, width }]}>{children}</View>
      </View>
    </>
  );
}

/**
 * A usage window's share as a thick bar. The fill is the provider's colour at low opacity, the
 * rest of the track is hatched, and a tick marks where even pacing would put the edge. A source
 * with no tint keeps its tone colour.
 */
export function UsageWindowMeter({
  percent,
  tone,
  tint,
  tickPercent,
}: {
  percent: number;
  tone: UsageTone;
  /** A hex colour, the ink marker for the theme's text colour, or null to use the tone colour. */
  tint: string | null;
  /** Where even pacing would put the edge, as a percent of the bar; null draws no tick. */
  tickPercent: number | null;
}) {
  const [width, setWidth] = useState(0);
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width),
    [],
  );
  const color = useMemo(() => barColor(tint, tone), [tint, tone]);
  const mark = paceMark(tickPercent, width);
  const fillPercent = clampPct(percent);
  return (
    <View onLayout={onLayout} style={styles.track}>
      {width > 0 ? (
        <Gapped mark={mark} width={width}>
          <Layers color={color} width={width} percent={fillPercent} />
        </Gapped>
      ) : null}
      {mark ? <View style={[styles.tick, { left: mark.at - TICK_WIDTH / 2 }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  track: {
    height: BAR_HEIGHT,
    borderRadius: BAR_RADIUS,
    backgroundColor: theme.colors.surface3,
    overflow: "hidden",
  },
  slice: { position: "absolute", top: 0, bottom: 0, overflow: "hidden" },
  sliceContent: { position: "absolute", top: 0, bottom: 0 },
  layers: { position: "absolute", left: 0, top: 0, bottom: 0 },
  fill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    opacity: FILL_OPACITY,
    variants: {
      tint: {
        ink: { backgroundColor: theme.colors.foreground },
        success: { backgroundColor: theme.colors.statusSuccess },
        warning: { backgroundColor: theme.colors.statusWarning },
        danger: { backgroundColor: theme.colors.statusDanger },
        hex: {},
      },
    },
  },
  hatch: {
    position: "absolute",
    right: 0,
    top: 0,
    bottom: 0,
    overflow: "hidden",
    opacity: HATCH_OPACITY,
  },
  hatchCanvas: { position: "absolute", left: 0, top: 0 },
  tick: {
    position: "absolute",
    top: 2,
    bottom: 2,
    width: TICK_WIDTH,
    borderRadius: 1,
    backgroundColor: theme.colors.foreground,
  },
}));
