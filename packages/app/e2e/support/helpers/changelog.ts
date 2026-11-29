import { expect, type Locator, type Page } from "@playwright/test";

const FORK_RELEASES_URL = /^https:\/\/api\.github\.com\/repos\/matchy233\/paseo\/releases(?:\?|$)/;

export interface ForkRelease {
  tag_name: string;
  published_at: string;
  body: string;
  prerelease?: boolean;
  draft?: boolean;
}

/**
 * Serves the fork's GitHub releases to the app, which is where What's new reads from.
 *
 * A release's notes are the markdown body GitHub stores for it, so a fixture states which
 * authoring shapes a test cares about.
 */
export async function serveForkReleases(page: Page, releases: ForkRelease[]): Promise<void> {
  await page.route(FORK_RELEASES_URL, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", json: releases }),
  );
}

export async function openWhatsNew(page: Page): Promise<Locator> {
  await page.getByTestId("sidebar-help").click();
  await expect(page.getByTestId("sidebar-help-menu")).toBeVisible();
  await page.getByTestId("sidebar-help-changelog").click();

  const sheet = page.getByTestId("changelog-sheet");
  await expect(sheet).toBeVisible();
  return sheet;
}

export function release(sheet: Locator, version: string): Locator {
  return sheet.getByTestId(`changelog-release-${version}`);
}
