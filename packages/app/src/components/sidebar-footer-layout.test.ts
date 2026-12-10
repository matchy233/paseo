import { describe, expect, it } from "vitest";
import {
  resolveSidebarFooterLayout,
  SIDEBAR_FOOTER_ACTIONS,
} from "@/components/sidebar-footer-layout";
import { DEFAULT_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH } from "@/stores/panel-store";

const TOUCH = 44;
const POINTER = 28;
const ROW_PADDING = 8;
const ALL_ACTIONS = [
  "add-project",
  "usage",
  "hosts",
  "schedules",
  "update-hosts",
  "help",
  "settings",
];

function layout(rowWidth: number, controlSize: number) {
  return resolveSidebarFooterLayout({
    rowWidth,
    controlSize,
    rowPadding: ROW_PADDING,
    actions: SIDEBAR_FOOTER_ACTIONS,
  });
}

describe("sidebar footer layout", () => {
  it("keeps every action inline at the default pointer width", () => {
    expect(layout(DEFAULT_SIDEBAR_WIDTH, POINTER)).toEqual({
      inline: ALL_ACTIONS,
      overflow: [],
    });
  });

  it("keeps Schedules beside Hosts at the default touch and minimum pointer widths", () => {
    for (const result of [
      layout(DEFAULT_SIDEBAR_WIDTH, TOUCH),
      layout(MIN_SIDEBAR_WIDTH, POINTER),
    ]) {
      expect(result).toEqual({
        inline: ["add-project", "usage", "hosts", "schedules", "settings"],
        overflow: ["update-hosts", "help"],
      });
    }
  });

  it("moves Usage, Schedules, host updates and Help behind the caret at minimum touch width", () => {
    expect(layout(MIN_SIDEBAR_WIDTH, TOUCH)).toEqual({
      inline: ["add-project", "hosts", "settings"],
      overflow: ["usage", "schedules", "update-hosts", "help"],
    });
  });

  it("keeps Settings and Add project inline longest", () => {
    // Three slots: two actions and the caret.
    expect(layout(3 * TOUCH + 2 * ROW_PADDING, TOUCH)).toEqual({
      inline: ["add-project", "settings"],
      overflow: ["usage", "hosts", "schedules", "update-hosts", "help"],
    });
    // Two slots: Settings and the caret.
    expect(layout(2 * TOUCH + 2 * ROW_PADDING, TOUCH)).toEqual({
      inline: ["settings"],
      overflow: ["add-project", "usage", "hosts", "schedules", "update-hosts", "help"],
    });
  });

  it("puts everything behind the caret when only the caret fits", () => {
    expect(layout(TOUCH + 2 * ROW_PADDING - 10, TOUCH)).toEqual({
      inline: [],
      overflow: ALL_ACTIONS,
    });
  });

  it("fits all seven actions exactly at their combined width", () => {
    const exact = 7 * TOUCH + 2 * ROW_PADDING;
    expect(layout(exact, TOUCH)).toEqual({ inline: ALL_ACTIONS, overflow: [] });
    // Browser layout rounds a little below the exact width.
    expect(layout(exact - 0.4, TOUCH).overflow).toEqual([]);
    expect(layout(exact - 1, TOUCH).overflow).toEqual(["update-hosts", "help"]);
  });

  it("only places the actions it is given", () => {
    expect(
      resolveSidebarFooterLayout({
        rowWidth: 3 * TOUCH + 2 * ROW_PADDING,
        controlSize: TOUCH,
        rowPadding: ROW_PADDING,
        actions: ["add-project", "hosts", "settings"],
      }),
    ).toEqual({ inline: ["add-project", "hosts", "settings"], overflow: [] });
  });

  // Laying out against a guessed width would paint a clipped row for a frame on narrow sidebars.
  it("places nothing before the row has been measured", () => {
    for (const controlSize of [TOUCH, POINTER]) {
      expect(layout(0, controlSize)).toEqual({ inline: [], overflow: [] });
    }
  });
});
