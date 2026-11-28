import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import {
  unavailable,
  type UsageAccount,
  type UsageReport,
  type UsageScope,
} from "@getpaseo/plugin/server/usage";

export const inputSchema = z.strictObject({});

/** Antigravity reports limits only through `agy -p /usage`, which Google does not allow third-party apps to run. */
export const NO_LIMITS_DETAIL =
  "Paseo cannot read Antigravity limits: only `agy /usage` shows them, and Google does not allow other apps to run agy.";

export async function discover(
  scope: UsageScope,
  home: string = homedir(),
): Promise<UsageAccount[]> {
  if (scope.kind !== "global") return [];
  return existsSync(path.join(home, ".gemini", "antigravity-cli"))
    ? [{ key: "antigravity", input: {} }]
    : [];
}

export async function fetchUsage(): Promise<UsageReport> {
  return unavailable({ kind: "no_quota", detail: NO_LIMITS_DETAIL });
}
