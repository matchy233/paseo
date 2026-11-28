import { expect, test } from "vitest";
import type { DesktopAppUpdateCheckResult } from "./desktop-updates";
import { resolvePendingAppUpdate } from "./pending-app-update";

const check: DesktopAppUpdateCheckResult = {
  hasUpdate: true,
  readyToInstall: true,
  downloading: false,
  currentVersion: "0.18.1-matchy.1",
  latestVersion: "0.18.1-matchy.2",
  body: null,
  date: null,
  errorMessage: null,
};

test("this app counts as outdated only while a fork release is available to install", () => {
  expect(resolvePendingAppUpdate("available", check)).toEqual({
    current: "0.18.1-matchy.1",
    latest: "0.18.1-matchy.2",
  });
  expect(resolvePendingAppUpdate("up-to-date", { ...check, hasUpdate: false })).toBeNull();
  expect(resolvePendingAppUpdate("installing", check)).toBeNull();
  expect(resolvePendingAppUpdate("available", { ...check, latestVersion: null })).toBeNull();
  expect(resolvePendingAppUpdate("idle", null)).toBeNull();
  expect(resolvePendingAppUpdate("available", null)).toBeNull();
  expect(resolvePendingAppUpdate("available", { ...check, latestVersion: "" })).toBeNull();
});
