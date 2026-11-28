import { expect, test } from "vitest";
import { parseLatestDaemonRelease } from "./latest-daemon-release";

test("reads the version from the npm registry's latest manifest", () => {
  expect(parseLatestDaemonRelease({ name: "@getpaseo/cli", version: "0.18.1" })).toBe("0.18.1");
});

test("rejects a manifest without a semver version", () => {
  expect(parseLatestDaemonRelease({ version: "latest" })).toBeNull();
  expect(parseLatestDaemonRelease({})).toBeNull();
  expect(parseLatestDaemonRelease("0.18.1")).toBeNull();
  expect(parseLatestDaemonRelease(null)).toBeNull();
});
