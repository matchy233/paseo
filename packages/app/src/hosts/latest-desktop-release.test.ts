import { expect, test } from "vitest";
import { parseLatestDesktopRelease, parseNewestForkRelease } from "./latest-desktop-release";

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

test("the Beta feed is the newest -matchy release, prerelease or not", () => {
  expect(
    parseNewestForkRelease([
      { tag_name: "v0.18.1-matchy.10", prerelease: false },
      { tag_name: "v0.18.1-matchy.11", prerelease: true },
      { tag_name: "v0.18.1-matchy.9", prerelease: true },
    ]),
  ).toBe("0.18.1-matchy.11");
  // GitHub orders the list by the target commit's date, not by version.
  expect(
    parseNewestForkRelease([
      { tag_name: "v0.18.1-matchy.2" },
      { tag_name: "v0.18.2-matchy.1" },
      { tag_name: "v0.18.1-matchy.3" },
    ]),
  ).toBe("0.18.2-matchy.1");
});

test("the Beta feed skips drafts, upstream tags and tags that are not versions", () => {
  expect(
    parseNewestForkRelease([
      { tag_name: "v0.18.1-matchy.12", draft: true },
      { tag_name: "v0.19.0" },
      { tag_name: "v0.19.0-beta.1", prerelease: true },
      { tag_name: "nightly" },
      { tag_name: 7 },
      null,
      { tag_name: "v0.18.1-matchy.4" },
    ]),
  ).toBe("0.18.1-matchy.4");
  expect(parseNewestForkRelease([{ tag_name: "v0.19.0" }])).toBeNull();
  expect(parseNewestForkRelease([])).toBeNull();
  expect(parseNewestForkRelease({ tag_name: "v0.18.1-matchy.4" })).toBeNull();
});
