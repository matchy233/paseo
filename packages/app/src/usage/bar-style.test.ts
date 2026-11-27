import { describe, expect, it } from "vitest";
import { barColor, hatchPath, paceMark, paceTickPercent, usageTint } from "./bar-style";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse("2026-11-27T12:00:00Z");

function windowEndingIn(ms: number, durationSeconds: number) {
  return { resetsAt: new Date(NOW + ms).toISOString(), durationSeconds };
}

describe("usageTint", () => {
  it("colours each provider the way the Usage plugin does", () => {
    expect(usageTint("claude")).toBe("#d97757");
    expect(usageTint("antigravity")).toBe("#8c7bd1");
    expect(usageTint("codex")).toBe("ink");
  });

  it("matches provider variants and ignores case", () => {
    expect(usageTint("Claude-Tesla")).toBe("#d97757");
    expect(usageTint("openai-codex")).toBe("ink");
    expect(usageTint("gemini")).toBe("#8c7bd1");
  });

  it("returns null for a source it does not know, so the bar keeps its tone colour", () => {
    expect(usageTint("some-other-source")).toBeNull();
  });
});

describe("paceTickPercent", () => {
  it("marks the share of time left when the bar shows what remains", () => {
    // 1 hour left of a 4 hour window: a quarter of the time is left.
    expect(paceTickPercent(windowEndingIn(HOUR, 4 * 3600), NOW, "remaining")).toBe(25);
  });

  it("marks the share of time used when the bar shows what is used", () => {
    expect(paceTickPercent(windowEndingIn(HOUR, 4 * 3600), NOW, "used")).toBe(75);
  });

  it("has no mark without a reset time or a window length", () => {
    expect(paceTickPercent({ resetsAt: null, durationSeconds: 3600 }, NOW, "remaining")).toBeNull();
    expect(
      paceTickPercent({ resetsAt: new Date(NOW + HOUR).toISOString() }, NOW, "remaining"),
    ).toBeNull();
    expect(paceTickPercent(windowEndingIn(HOUR, 0), NOW, "remaining")).toBeNull();
  });

  it("stays within the bar when the reset is already past or far away", () => {
    expect(paceTickPercent(windowEndingIn(-HOUR, 3600), NOW, "remaining")).toBe(0);
    expect(paceTickPercent(windowEndingIn(10 * HOUR, 3600), NOW, "remaining")).toBe(100);
  });
});

describe("paceMark", () => {
  it("centres the tick on the share and cuts a 6px gap around it", () => {
    expect(paceMark(50, 200)).toEqual({ at: 100, gapStart: 97, gapEnd: 103 });
  });

  it("keeps the gap inside the bar at either end", () => {
    expect(paceMark(0, 200)).toEqual({ at: 3, gapStart: 0, gapEnd: 6 });
    expect(paceMark(100, 200)).toEqual({ at: 197, gapStart: 194, gapEnd: 200 });
  });

  it("draws nothing without a share or below 6px of width", () => {
    expect(paceMark(null, 200)).toBeNull();
    expect(paceMark(50, 5)).toBeNull();
  });
});

describe("hatchPath", () => {
  it("draws one rising stripe every 7px across the canvas", () => {
    const path = hatchPath(32, 14);
    const stripes = path.split("M").filter(Boolean);
    expect(stripes.length).toBeGreaterThanOrEqual(5);
    for (const stripe of stripes) expect(stripe).toMatch(/^-?[\d.]+ 0L-?[\d.]+ 14$/);
  });

  it("starts the first stripe a hair inside the top edge", () => {
    expect(hatchPath(32, 14).startsWith("M2.12 0L-11.88 14")).toBe(true);
  });
});

describe("barColor", () => {
  it("uses the provider's own colour when the source has one", () => {
    expect(barColor("#d97757", "danger")).toEqual({ hex: "#d97757" });
  });

  it("uses the theme's ink for Codex, whatever the tone", () => {
    expect(barColor("ink", "danger")).toEqual({ theme: "ink" });
  });

  it("falls back to the tone colour for a source with no tint", () => {
    expect(barColor(null, "danger")).toEqual({ theme: "danger" });
    expect(barColor(null, "warning")).toEqual({ theme: "warning" });
    expect(barColor(null, "default")).toEqual({ theme: "success" });
    expect(barColor(null, "ok")).toEqual({ theme: "success" });
  });
});
