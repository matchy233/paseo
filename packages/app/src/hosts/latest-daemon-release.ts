import { useFetchQuery } from "@/data/query";
import valid from "semver/functions/valid.js";

// The daemon cannot report its newest release, so the app asks npm for hosts that update from there.
const LATEST_DAEMON_RELEASE_URL = "https://registry.npmjs.org/@getpaseo/cli/latest";
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

export function parseLatestDaemonRelease(manifest: unknown): string | null {
  if (typeof manifest !== "object" || manifest === null || !("version" in manifest)) return null;
  const { version } = manifest;
  return typeof version === "string" && valid(version) !== null ? version : null;
}

async function fetchLatestDaemonRelease(): Promise<string | null> {
  const response = await fetch(LATEST_DAEMON_RELEASE_URL);
  if (!response.ok) throw new Error(`npm registry request failed: ${response.status}`);
  return parseLatestDaemonRelease(await response.json());
}

export function useLatestDaemonRelease(): string | null {
  const { data } = useFetchQuery({
    queryKey: ["latest-daemon-release"],
    queryFn: fetchLatestDaemonRelease,
    dataShape: "value",
    staleTimeMs: CHECK_INTERVAL_MS,
    refetchInterval: CHECK_INTERVAL_MS,
  });
  return data ?? null;
}
