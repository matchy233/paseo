import { expect, test } from "vitest";
import { parseLatestDesktopRelease } from "./latest-desktop-release";

test("reads the version from the fork's latest GitHub release tag", () => {
  expect(parseLatestDesktopRelease({ tag_name: "v0.18.1-matchy.3", prerelease: false })).toBe(
    "0.18.1-matchy.3",
  );
  expect(parseLatestDesktopRelease({ tag_name: "0.18.1-matchy.3" })).toBe("0.18.1-matchy.3");
});

test("rejects a release without a semver tag", () => {
  expect(parseLatestDesktopRelease({ tag_name: "nightly" })).toBeNull();
  expect(parseLatestDesktopRelease({ tag_name: 3 })).toBeNull();
  expect(parseLatestDesktopRelease({})).toBeNull();
  expect(parseLatestDesktopRelease("v0.18.1-matchy.3")).toBeNull();
  expect(parseLatestDesktopRelease(null)).toBeNull();
});
