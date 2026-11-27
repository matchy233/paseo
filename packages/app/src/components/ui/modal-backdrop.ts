/** Unistyles' style types already know the backdrop filter keys; they only apply on the web. */
export interface BackdropStyle {
  backgroundColor: string;
  backdropFilter?: string;
  WebkitBackdropFilter?: string;
}

// The scrim behind a dialog, after T3 Code's `dialog-backdrop` (apps/web/src/index.css): the
// theme's background at 60% (64% in dark themes) over a 4px blur of what is behind it.
const LIGHT_ALPHA = 0.6;
const DARK_ALPHA = 0.64;
const BLUR = "blur(4px)";
/** What the scrim was before it took the theme's colour; kept for a colour that cannot be read. */
const PLAIN_SCRIM = "rgba(0, 0, 0, 0.55)";

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*[\d.]+\s*)?\)$/i;

function channels(color: string): [number, number, number] | null {
  const hex = HEX.exec(color)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
    return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as [number, number, number];
  }
  const rgb = RGB.exec(color);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/** `color` at `alpha`, or null for a format it cannot read. */
export function withAlpha(color: string, alpha: number): string | null {
  const rgb = channels(color);
  return rgb ? `rgba(${rgb.join(", ")}, ${alpha})` : null;
}

/**
 * The backdrop of a dialog or a modal sheet. On the web CSS mixes the colour, so whatever the
 * theme holds works (T3 writes the same `color-mix`) and the blur applies. Native cannot blur, and
 * has to read the colour to give it an alpha.
 */
export function dialogBackdropStyle(
  background: string,
  colorScheme: "light" | "dark",
  web: boolean,
): BackdropStyle {
  const alpha = colorScheme === "dark" ? DARK_ALPHA : LIGHT_ALPHA;
  if (web) {
    return {
      backgroundColor: `color-mix(in srgb, ${background} ${Math.round(alpha * 100)}%, transparent)`,
      backdropFilter: BLUR,
      WebkitBackdropFilter: BLUR,
    };
  }
  return { backgroundColor: withAlpha(background, alpha) ?? PLAIN_SCRIM };
}

export interface DialogCardStyle {
  borderColor: string;
  boxShadow: string;
}

/**
 * What lifts a dialog off its backdrop, after T3 Code's `dialog-glass`: a faint edge and a large,
 * soft, downward shadow whose negative spread keeps it from showing at the sides. Dark themes get
 * a deeper shadow and a 1px highlight along the top edge. Spread over a card's own style.
 */
export function dialogCardStyle(colorScheme: "light" | "dark"): DialogCardStyle {
  if (colorScheme === "dark") {
    return {
      borderColor: "rgba(255, 255, 255, 0.08)",
      boxShadow: "inset 0 1px rgba(255, 255, 255, 0.04), 0 24px 72px -20px rgba(0, 0, 0, 0.9)",
    };
  }
  return {
    borderColor: "rgba(0, 0, 0, 0.1)",
    boxShadow: "0 24px 64px -24px rgba(0, 0, 0, 0.65)",
  };
}

/** Behind a full-screen image: T3's media backdrop is black at 75% and not blurred. */
export const MEDIA_BACKDROP_STYLE: BackdropStyle = { backgroundColor: "rgba(0, 0, 0, 0.75)" };
