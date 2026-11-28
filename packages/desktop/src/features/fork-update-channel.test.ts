import { expect, test } from "vitest";
import { updaterChannelFor } from "./fork-update-channel.js";

test("Stable follows the fork's Latest release and never sees prereleases", () => {
  expect(updaterChannelFor("stable")).toEqual({ allowPrerelease: false, channel: "latest" });
});

test("Beta takes the newest -matchy release, prerelease or not", () => {
  expect(updaterChannelFor("beta")).toEqual({ allowPrerelease: true, channel: "matchy" });
});
