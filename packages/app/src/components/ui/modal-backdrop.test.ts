import { describe, expect, it } from "vitest";
import {
  dialogBackdropStyle,
  dialogCardStyle,
  MEDIA_BACKDROP_STYLE,
  withAlpha,
} from "./modal-backdrop";

describe("withAlpha", () => {
  it("reads six-digit, three-digit and rgb colours", () => {
    expect(withAlpha("#fafaff", 0.6)).toBe("rgba(250, 250, 255, 0.6)");
    expect(withAlpha("#fff", 0.5)).toBe("rgba(255, 255, 255, 0.5)");
    expect(withAlpha("rgb(10, 20, 30)", 0.25)).toBe("rgba(10, 20, 30, 0.25)");
  });

  it("replaces the alpha a colour already has", () => {
    expect(withAlpha("rgba(10, 20, 30, 0.9)", 0.4)).toBe("rgba(10, 20, 30, 0.4)");
  });

  it("returns null for a colour it cannot read", () => {
    expect(withAlpha("hotpink", 0.6)).toBeNull();
    expect(withAlpha("var(--background)", 0.6)).toBeNull();
  });
});

describe("dialogBackdropStyle", () => {
  it("tints the backdrop with the theme background at 60%, as T3's dialog backdrop does", () => {
    expect(dialogBackdropStyle("#fafaff", "light", false)).toEqual({
      backgroundColor: "rgba(250, 250, 255, 0.6)",
    });
  });

  it("is a little denser in dark themes", () => {
    expect(dialogBackdropStyle("#0e1d20", "dark", false).backgroundColor).toBe(
      "rgba(14, 29, 32, 0.64)",
    );
  });

  it("on the web lets CSS mix the colour, so any colour the theme holds works", () => {
    expect(dialogBackdropStyle("var(--colors-background)", "light", true)).toEqual({
      backgroundColor: "color-mix(in srgb, var(--colors-background) 60%, transparent)",
      backdropFilter: "blur(4px)",
      WebkitBackdropFilter: "blur(4px)",
    });
    expect(dialogBackdropStyle("#0e1d20", "dark", true).backgroundColor).toBe(
      "color-mix(in srgb, #0e1d20 64%, transparent)",
    );
  });

  it("falls back to a plain dark scrim where it cannot read the colour and cannot blur", () => {
    expect(dialogBackdropStyle("hotpink", "light", false)).toEqual({
      backgroundColor: "rgba(0, 0, 0, 0.55)",
    });
  });
});

describe("MEDIA_BACKDROP_STYLE", () => {
  it("is black at 75% with no blur, so images keep their colours", () => {
    expect(MEDIA_BACKDROP_STYLE).toEqual({ backgroundColor: "rgba(0, 0, 0, 0.75)" });
  });
});

describe("dialogCardStyle", () => {
  it("lifts a light dialog off its backdrop with T3's large soft shadow and a faint edge", () => {
    expect(dialogCardStyle("light")).toEqual({
      borderColor: "rgba(0, 0, 0, 0.1)",
      boxShadow: "0 24px 64px -24px rgba(0, 0, 0, 0.65)",
    });
  });

  it("uses a deeper shadow and a top highlight in dark themes", () => {
    expect(dialogCardStyle("dark")).toEqual({
      borderColor: "rgba(255, 255, 255, 0.08)",
      boxShadow: "inset 0 1px rgba(255, 255, 255, 0.04), 0 24px 72px -20px rgba(0, 0, 0, 0.9)",
    });
  });
});
