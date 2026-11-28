import { useFetchQuery } from "@/data/query";
import valid from "semver/functions/valid.js";

// GitHub's Latest release is the Stable feed; remote hosts are compared with it whatever their channel.
const LATEST_DESKTOP_RELEASE_URL = "https://api.github.com/repos/matchy233/paseo/releases/latest";
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

export function parseLatestDesktopRelease(release: unknown): string | null {
  if (typeof release !== "object" || release === null || !("tag_name" in release)) return null;
  const { tag_name: tag } = release;
  if (typeof tag !== "string") return null;
  const version = tag.startsWith("v") ? tag.slice(1) : tag;
  return valid(version) !== null ? version : null;
}

async function fetchLatestDesktopRelease(): Promise<string | null> {
  const response = await fetch(LATEST_DESKTOP_RELEASE_URL);
  if (!response.ok) throw new Error(`GitHub release request failed: ${response.status}`);
  return parseLatestDesktopRelease(await response.json());
}

export function useLatestDesktopRelease(): string | null {
  const { data } = useFetchQuery({
    queryKey: ["latest-desktop-release"],
    queryFn: fetchLatestDesktopRelease,
    dataShape: "value",
    staleTimeMs: CHECK_INTERVAL_MS,
    refetchInterval: CHECK_INTERVAL_MS,
  });
  return data ?? null;
}
