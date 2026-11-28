import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { discover, fetchUsage, NO_LIMITS_DETAIL } from "./usage.js";

const scope = { kind: "global" } as const;

test("lists one account when Antigravity is installed, and none otherwise", async () => {
  const home = await mkdtemp(join(tmpdir(), "agy-usage-"));
  expect(await discover(scope, home)).toEqual([]);
  await mkdir(join(home, ".gemini", "antigravity-cli"), { recursive: true });
  expect(await discover(scope, home)).toEqual([{ key: "antigravity", input: {} }]);
  expect(await discover({ kind: "session", provider: "antigravity", env: {} }, home)).toEqual([]);
});

test("explains that the limits cannot be read", async () => {
  expect(await fetchUsage()).toEqual({
    status: "unavailable",
    problem: { kind: "no_quota", detail: NO_LIMITS_DETAIL },
  });
});
