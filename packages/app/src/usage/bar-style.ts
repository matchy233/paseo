import type { UsageDisplayAs } from "./preferences";
import type { UsageTone } from "./types";

// The look of a usage window's bar: a provider-tinted fill, a hatched refill area and a pace tick.
// The geometry follows the Usage plugin (itself a port of T3 Code's limit bars).

const CLAUDE_TINT = "#d97757";
const ANTIGRAVITY_TINT = "#8c7bd1";
/** Codex is drawn in the theme's ink so it reads in light and dark themes. */
export const INK_TINT = "ink";

/** A hex colour, `INK_TINT` for the theme's text colour, or null for a source with no tint. */
export function usageTint(sourceId: string): string | null {
  const id = sourceId.toLowerCase();
  if (id.includes("claude")) return CLAUDE_TINT;
  if (id.includes("antigravity") || id.includes("gemini")) return ANTIGRAVITY_TINT;
  if (id.includes("codex") || id.includes("openai")) return INK_TINT;
  return null;
}

/** A bar's colour: the provider's own hex, or one of the theme's colours. */
export type BarColor = { hex: string } | { theme: "ink" | "success" | "warning" | "danger" };

const TONE_COLORS: Record<string, "success" | "warning" | "danger"> = {
  danger: "danger",
  warning: "warning",
};

/** The provider tint when there is one; otherwise the colour of the window's tone. */
export function barColor(tint: string | null, tone: UsageTone): BarColor {
  if (tint === INK_TINT) return { theme: "ink" };
  if (tint !== null) return { hex: tint };
  return { theme: TONE_COLORS[tone] ?? "success" };
}

interface WindowClock {
  resetsAt?: string | null;
  durationSeconds?: number;
}

/**
 * Where even pacing would put the bar's edge, as a percent of the bar. A bar that shows what is
 * used is at the share of time elapsed; one that shows what remains is at the share still to go.
 */
export function paceTickPercent(
  window: WindowClock,
  now: number,
  displayAs: UsageDisplayAs,
): number | null {
  const reset = Date.parse(window.resetsAt ?? "");
  const duration = (window.durationSeconds ?? 0) * 1_000;
  if (!Number.isFinite(reset) || duration <= 0) return null;
  const elapsed = Math.max(0, Math.min(1, (duration - (reset - now)) / duration));
  return Math.round((displayAs === "used" ? elapsed : 1 - elapsed) * 100);
}

const GAP_HALF = 3;

export interface PaceMark {
  /** Tick centre, in px from the bar's left edge. */
  readonly at: number;
  readonly gapStart: number;
  readonly gapEnd: number;
}

/** Below 6px there is no room for the gap and the tick, so the bar draws neither. */
export function paceMark(percent: number | null, width: number): PaceMark | null {
  if (percent === null || width < 2 * GAP_HALF) return null;
  const at = Math.min(width - GAP_HALF, Math.max(GAP_HALF, (percent / 100) * width));
  return { at, gapStart: at - GAP_HALF, gapEnd: at + GAP_HALF };
}

const STRIPE_PERIOD = 7;
/** A 1px stripe at 135deg is centred 1.5px along the diagonal. */
const STRIPE_OFFSET = 1.5 * Math.SQRT2;

const fixed = (value: number) => Number(value.toFixed(2)).toString();

/** 1px stripes rising to the right every 7px across a `side` px canvas, `height` px tall. */
export function hatchPath(side: number, height: number): string {
  const segments: string[] = [];
  for (let c = STRIPE_OFFSET; c - height < side; c += STRIPE_PERIOD) {
    segments.push(`M${fixed(c)} 0L${fixed(c - height)} ${fixed(height)}`);
  }
  return segments.join("");
}
