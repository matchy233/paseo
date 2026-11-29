import { expect, test, type Page } from "../support/fixtures";
import { gotoAppShell, openSettings } from "../support/helpers/app";
import { openSettingsSection } from "../support/helpers/settings";
import { openWhatsNew, release, serveForkReleases } from "../support/helpers/changelog";
import {
  chooseFromPhoneMore,
  phoneFloatingControls,
  phoneMoreRow,
  phoneMoreSheet,
} from "../support/helpers/phone-sidebar";

const DISCORD_DESTINATION =
  /^https:\/\/(?:discord\.gg\/jz8T2uahpH|discord\.com\/invite\/jz8T2uahpH)(?:[/?#]|$)/;
const GITHUB_ISSUE_DESTINATION =
  /^https:\/\/github\.com\/(?:getpaseo\/paseo\/issues\/new(?:\/choose)?(?:[/?#]|$)|login\?return_to=https%3A%2F%2Fgithub\.com%2Fgetpaseo%2Fpaseo%2Fissues%2Fnew$)/;
const RELEASES_DESTINATION = /^https:\/\/github\.com\/matchy233\/paseo\/releases(?:[/?#]|$)/;
// The name and the version are separate cells of a key/value row, so they meet with no space
// between them in the row's text content.
const APP_VERSION = /^Paseo\s*v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

async function openHelpMenu(page: Page): Promise<void> {
  await page.getByTestId("sidebar-help").click();
  await expect(page.getByTestId("sidebar-help-menu")).toBeVisible();
}

async function expectDiagnosticReport(page: Page): Promise<void> {
  const sheet = page.getByTestId("app-diagnostic-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Copy diagnostic" })).toBeEnabled();
  await expect(page.getByText(/App version:/).first()).toBeVisible();
}

async function closeSheet(page: Page, testID: string): Promise<void> {
  const sheet = page.getByTestId(testID);
  await sheet.getByLabel("Close").click();
  await expect(sheet).not.toBeVisible();
}

async function expectExternalPage(
  page: Page,
  actionTestID: string,
  expectedUrl: RegExp,
): Promise<void> {
  const popupPromise = page.waitForEvent("popup");
  await page.getByTestId(actionTestID).click();
  const popup = await popupPromise;
  expect(popup.url()).toMatch(expectedUrl);
  await popup.close();
}

test("opens troubleshooting and support destinations", async ({ page }) => {
  await gotoAppShell(page);
  await expect(page.getByTestId("sidebar-help")).toBeVisible();

  await test.step("opens diagnostics and keyboard shortcuts", async () => {
    await openHelpMenu(page);
    await expect(page.getByText("Help", { exact: true })).toBeVisible();
    await expect(page.getByText("Report an issue", { exact: true })).toBeVisible();
    await expect(page.getByText("What's new", { exact: true })).toBeVisible();
    await expect(page.getByTestId("sidebar-help-version")).toHaveText(APP_VERSION);

    await page.getByTestId("sidebar-help-diagnostics").click();
    await expectDiagnosticReport(page);
    await closeSheet(page, "app-diagnostic-sheet");

    await openHelpMenu(page);
    await page.getByTestId("sidebar-help-shortcuts").click();
    await expect(page.getByTestId("keyboard-shortcuts-dialog")).toBeVisible();
    await closeSheet(page, "keyboard-shortcuts-dialog");
  });

  await test.step("opens support pages", async () => {
    await openHelpMenu(page);
    await expectExternalPage(page, "sidebar-help-discord", DISCORD_DESTINATION);

    await openHelpMenu(page);
    await expectExternalPage(page, "sidebar-help-github", GITHUB_ISSUE_DESTINATION);
  });
});

test("renders the fork's releases in the app and links the releases page", async ({ page }) => {
  // The fork's What's new lists its GitHub releases: each one is a version, a date and the
  // markdown notes written for it. Drafts and, on the Stable channel, prereleases stay out.
  await serveForkReleases(page, [
    {
      tag_name: "v9.1.0-matchy.2",
      published_at: "2026-03-04T10:00:00Z",
      body: [
        "- **Background tasks:** Paseo now shows the tasks an agent is running.",
        "- Fixed a crash",
      ].join("\n"),
    },
    {
      tag_name: "v9.2.0-matchy.1-beta.1",
      published_at: "2026-03-05T10:00:00Z",
      body: "- Only on the Beta channel",
      prerelease: true,
    },
    {
      tag_name: "v9.3.0-matchy.1",
      published_at: "2026-03-06T10:00:00Z",
      body: "- Not published yet",
      draft: true,
    },
    {
      tag_name: "v9.0.0-matchy.1",
      published_at: "2026-02-01T10:00:00Z",
      body: "- Fixed an older thing",
    },
  ]);
  await gotoAppShell(page);

  const sheet = await openWhatsNew(page);
  const latest = release(sheet, "9.1.0-matchy.2");
  const older = release(sheet, "9.0.0-matchy.1");

  await test.step("shows each release with its date and notes, newest first", async () => {
    await expect(latest.getByText("March 4, 2026", { exact: true })).toBeVisible();
    await expect(latest.getByText("Paseo now shows the tasks an agent is running.")).toBeVisible();
    await expect(latest.getByText("Fixed a crash")).toBeVisible();
    await expect(older.getByText("Fixed an older thing")).toBeVisible();
    await expect(sheet.locator('[data-testid^="changelog-release-"]')).toHaveText([
      /9\.1\.0-matchy\.2/,
      /9\.0\.0-matchy\.1/,
    ]);
  });

  await test.step("hides prereleases and drafts", async () => {
    await expect(release(sheet, "9.2.0-matchy.1-beta.1")).toHaveCount(0);
    await expect(release(sheet, "9.3.0-matchy.1")).toHaveCount(0);
  });

  await expectExternalPage(page, "changelog-open-website", RELEASES_DESTINATION);
  await closeSheet(page, "changelog-sheet");
});

test("searches keyboard shortcuts from the sidebar help menu", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
  });
  await gotoAppShell(page);
  await openHelpMenu(page);
  await page.getByTestId("sidebar-help-shortcuts").click();

  const dialog = page.getByTestId("keyboard-shortcuts-dialog");
  const search = page.getByPlaceholder("Search shortcuts");

  await search.fill("command+n");
  await expect(dialog.getByText("New workspace", { exact: true })).toBeVisible();

  await search.fill("interrupt");

  await expect(dialog.getByText("Interrupt agent", { exact: true })).toBeVisible();
  await expect(dialog.getByText("New workspace", { exact: true })).toHaveCount(0);

  await search.fill("no matching shortcut");
  await expect(dialog.getByText("No results found", { exact: true })).toBeVisible();

  await search.fill("");
  await expect(dialog.getByText("New workspace", { exact: true })).toBeVisible();
});

test("keeps diagnostics available from Settings after globalizing the sheet", async ({ page }) => {
  await gotoAppShell(page);
  await openSettings(page);
  await openSettingsSection(page, "about");

  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expectDiagnosticReport(page);
});

test.describe("compact sidebar help", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("floating controls provide finger-sized targets and accept taps beyond the glyph", async ({
    page,
  }) => {
    await gotoAppShell(page);
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    await expectFingerSizedFloatingControls(page);
    await tapMoreNearTargetEdge(page);
    await phoneMoreRow(page, "Help and support").click();
    await page.getByTestId("sidebar-help-diagnostics").click();
    await expectDiagnosticReport(page);
  });

  test("offers diagnostics without advertising disabled keyboard shortcuts", async ({ page }) => {
    await gotoAppShell(page);
    await page.getByRole("button", { name: "Open menu", exact: true }).click();

    await chooseFromPhoneMore(page, "Help and support");
    await expect(page.getByTestId("sidebar-help-diagnostics")).toBeVisible();
    await expect(page.getByTestId("sidebar-help-shortcuts")).toHaveCount(0);
    await page.getByTestId("sidebar-help-diagnostics").click();
    await expectDiagnosticReport(page);
  });
});

const MIN_TARGET_SIZE = 44;
// Capsule buttons are 40×40 concentric circles centered inside the 46px interior (with vertical
// hitSlop on native) and meet edge to edge so the whole capsule presses.
const CAPSULE_PITCH = 40;

async function expectFingerSizedFloatingControls(page: Page): Promise<void> {
  const buttons = phoneFloatingControls(page).getByRole("button");
  await expect(buttons).toHaveCount(4);
  // One frame's boxes: the drawer can still be sliding between separate reads.
  const boxes = await buttons.evaluateAll((elements) =>
    elements.map((element) => {
      const { x, width, height } = element.getBoundingClientRect();
      return { name: element.getAttribute("aria-label"), x, width, height };
    }),
  );
  expect(boxes.map((box) => box.name)).toEqual(["Search", "Settings", "More", "New workspace"]);
  const capsule = boxes.slice(0, 3);
  const newWorkspace = boxes[3]!;
  // Layout can report a 40pt/44pt box as 39.99999/43.99999, so compare at a hundredth of a point.
  for (const box of capsule) {
    expect(Math.abs(box.width - CAPSULE_PITCH)).toBeLessThan(0.01);
    expect(Math.abs(box.height - CAPSULE_PITCH)).toBeLessThan(0.01);
  }
  for (const [index, box] of capsule.slice(1).entries()) {
    const previous = capsule[index]!;
    expect(Math.abs(box.x - (previous.x + previous.width))).toBeLessThan(0.01);
  }
  expect(newWorkspace.width).toBeGreaterThanOrEqual(MIN_TARGET_SIZE - 0.01);
  expect(newWorkspace.height).toBeGreaterThanOrEqual(MIN_TARGET_SIZE - 0.01);
}

/**
 * A tap near the bottom edge of More's circle, below its glyph, still opens the sheet. The tap
 * stays off the corners: the button and the capsule are rounded, and a rounded corner takes no taps.
 */
async function tapMoreNearTargetEdge(page: Page): Promise<void> {
  const button = phoneFloatingControls(page).getByRole("button", { name: "More", exact: true });
  await button.tap({ position: { x: CAPSULE_PITCH / 2, y: CAPSULE_PITCH - 3 } });
  await expect(phoneMoreSheet(page)).toBeVisible();
}
