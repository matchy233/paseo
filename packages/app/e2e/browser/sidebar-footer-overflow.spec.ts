import type { WebSocketRoute } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { addProjectFlow } from "../support/helpers/add-project-flow";
import { gotoAppShell } from "../support/helpers/app";
import { daemonWsRoutePattern } from "../support/helpers/daemon-port";
import {
  chooseFooterOverflowAction,
  expectFooterLine,
  expectFooterMenusInsideViewport,
  expectFooterNeverClipped,
  expectFooterOverflowActions,
  footerOverflowMenu,
  openFooterOverflow,
  routeNewerDaemonRelease,
  seedDockedSidebarWidth,
  watchFooterClipping,
} from "../support/helpers/sidebar-footer-overflow";
import { addOfflineHostsAndReload, expectHostsSettingsOpen } from "../support/helpers/hosts";
import { seedSidebarFooterPreferences } from "../support/helpers/sidebar-nav-settings";
import { openCompactSidebar } from "../support/helpers/usage-sidebar-item";

// These lines hold all five actions: the Usage icon is in the line while the Usage item is off.
test.beforeEach(async ({ page }) => {
  await seedSidebarFooterPreferences(page, [{ key: "usage", visible: false }]);
});

const TOUCH_CONTROL = 44;
const MIN_SIDEBAR_WIDTH = 200;
const ALL_INLINE = [
  "sidebar-add-project",
  "sidebar-usage-icon",
  "sidebar-hosts-trigger",
  "sidebar-update-hosts",
  "sidebar-help",
  "sidebar-settings",
];
// At 200pt the footer fits three 44pt buttons and the caret.
const NARROW_TOUCH_LINE = [
  "sidebar-add-project",
  "sidebar-hosts-trigger",
  "sidebar-footer-overflow",
  "sidebar-settings",
];

test.describe("Sidebar footer on a touch screen", () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true });

  test("a narrow docked sidebar moves the actions it can't fit behind a caret", async ({
    page,
  }) => {
    await routeNewerDaemonRelease(page);
    await seedDockedSidebarWidth(page, MIN_SIDEBAR_WIDTH);
    await watchFooterClipping(page);
    await gotoAppShell(page);
    await expectFooterLine(page, { testIDs: NARROW_TOUCH_LINE, controlSize: TOUCH_CONTROL });
    await expectFooterNeverClipped(page);

    await test.step("Help opens as a page of the overflow menu", async () => {
      await openFooterOverflow(page);
      await expectFooterOverflowActions(page, ["Usage", "Update 1 host", "Help and support"]);
      await chooseFooterOverflowAction(page, "Help and support");
      await expect(page.getByRole("menuitem", { name: "What's new" })).toBeVisible();
      await expect(page.getByTestId("sidebar-help-menu")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(footerOverflowMenu(page)).toBeHidden();
    });

    await test.step("Usage opens from the overflow menu", async () => {
      await openFooterOverflow(page);
      await chooseFooterOverflowAction(page, "Usage");
      await expect(footerOverflowMenu(page)).toBeHidden();
      const usage = page.getByTestId("usage-modal").or(page.getByTestId("plugin-usage-modal"));
      await expect(usage).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(usage).toBeHidden();
    });

    await test.step("Add project and Settings shortcuts still work", async () => {
      await page.keyboard.press("Control+o");
      await expect(addProjectFlow(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(addProjectFlow(page)).toBeHidden();
      await page.keyboard.press("Control+,");
      await expect(page).toHaveURL(/\/settings\/general$/);
    });
  });

  test("the default sidebar width keeps all six actions inline", async ({ page }) => {
    await routeNewerDaemonRelease(page);
    await gotoAppShell(page);
    await expectFooterLine(page, { testIDs: ALL_INLINE, controlSize: TOUCH_CONTROL });
  });
});

test.describe("Sidebar footer in a compact overlay narrower than the footer", () => {
  test.use({ viewport: { width: 220, height: 800 }, hasTouch: true });

  test("the overflow menu reaches the hidden actions", async ({ page }) => {
    await routeNewerDaemonRelease(page);
    await watchFooterClipping(page);
    await gotoAppShell(page);
    await openCompactSidebar(page);
    await expectFooterLine(page, { testIDs: NARROW_TOUCH_LINE, controlSize: TOUCH_CONTROL });
    await expectFooterNeverClipped(page);
    await openFooterOverflow(page);
    await expectFooterOverflowActions(page, ["Usage", "Update 1 host", "Help and support"]);
    await expectFooterMenusInsideViewport(page);
  });
});

test.describe("Sidebar footer on a short, narrow phone", () => {
  // 164pt for buttons holds Settings, Add project and the caret, so Hosts moves behind it.
  test.use({ viewport: { width: 180, height: 360 }, hasTouch: true });

  test("the overflow Hosts page scrolls to its last host, Add host and Manage hosts", async ({
    page,
  }) => {
    await routeNewerDaemonRelease(page);
    await gotoAppShell(page);
    await addOfflineHostsAndReload(
      page,
      Array.from({ length: 10 }, (_, index) => ({
        serverId: `overflow-host-${index}`,
        label: `Overflow host ${index}`,
      })),
    );
    await openCompactSidebar(page);
    await expectFooterLine(page, {
      testIDs: ["sidebar-add-project", "sidebar-footer-overflow", "sidebar-settings"],
      controlSize: TOUCH_CONTROL,
    });
    await openFooterOverflow(page);
    await expectFooterOverflowActions(page, [
      "Usage",
      "Hosts",
      "Update 1 host",
      "Help and support",
    ]);
    await expectFooterMenusInsideViewport(page);
    await chooseFooterOverflowAction(page, "Hosts");
    await expectFooterMenusInsideViewport(page);
    const addHost = page.getByRole("menuitem", { name: "Add host" });
    await addHost.scrollIntoViewIfNeeded();
    await expect(page.getByRole("menuitem", { name: "Overflow host 9" })).toBeVisible();
    await expect(addHost).toBeInViewport();
    await addHost.click();
    await expect(page.getByText("Add connection", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Add connection", { exact: true })).toBeHidden();

    await openFooterOverflow(page);
    await chooseFooterOverflowAction(page, "Hosts");
    await page.getByRole("menuitem", { name: "Manage hosts" }).click();
    await expectHostsSettingsOpen(page);
  });
});

test("host updates require confirmation and show a dismissible host-specific failure", async ({
  page,
}) => {
  await routeNewerDaemonRelease(page);
  const failure = "The daemon could not install the package.";
  const pendingReply = Promise.withResolvers<{ route: WebSocketRoute; requestId: string }>();
  await page.routeWebSocket(daemonWsRoutePattern(), (browser) => {
    const server = browser.connectToServer();
    browser.onMessage((message) => {
      const envelope: { type?: string; message?: { type?: string; requestId?: string } } =
        JSON.parse(String(message));
      const request = envelope.type === "session" ? envelope.message : undefined;
      if (request?.type !== "daemon.update.request" || !request.requestId) {
        server.send(message);
        return;
      }
      pendingReply.resolve({ route: browser, requestId: request.requestId });
    });
  });
  await gotoAppShell(page);
  const update = page.getByTestId("sidebar-update-hosts");

  page.once("dialog", (dialog) => dialog.dismiss());
  await update.click();
  await expect(update).toBeEnabled();
  await expect(page.getByTestId("sidebar-host-update-progress")).toBeHidden();

  let confirmation = "";
  page.once("dialog", (dialog) => {
    confirmation = dialog.message();
    return dialog.accept();
  });
  await update.click();
  expect(confirmation).toContain("localhost");
  await expect(page.getByTestId("sidebar-host-update-progress")).toBeVisible();
  await expect(update).toBeDisabled();
  const { route, requestId } = await pendingReply.promise;
  route.send(
    JSON.stringify({
      type: "session",
      message: {
        type: "daemon.update.response",
        payload: {
          requestId,
          success: false,
          error: failure,
          previousVersion: null,
          newVersion: null,
        },
      },
    }),
  );
  const result = page.getByTestId("sidebar-host-update-result");
  await expect(result).toContainText(`localhost — ${failure}`);
  await expect(update).toBeEnabled();
  await result.getByRole("button", { name: "Dismiss" }).click();
  await expect(result).toBeHidden();
});
