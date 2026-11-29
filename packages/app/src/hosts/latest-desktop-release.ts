import { useMemo } from "react";
import { useFetchQuery } from "@/data/query";
import gt from "semver/functions/gt.js";
import prerelease from "semver/functions/prerelease.js";
import valid from "semver/functions/valid.js";

// The two feeds a fork desktop app updates from, by release channel (docs/fork-release.md):
// Stable reads GitHub's Latest release, Beta the newest -matchy release including prereleases.
const LATEST_DESKTOP_RELEASE_URL = "https://api.github.com/repos/matchy233/paseo/releases/latest";
const FORK_DESKTOP_RELEASES_URL =
  "https://api.github.com/repos/matchy233/paseo/releases?per_page=30";
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

export interface DesktopReleases {
  stable: string | null;
  beta: string | null;
}

export function parseLatestDesktopRelease(release: unknown): string | null {
  if (typeof release !== "object" || release === null || !("tag_name" in release)) return null;
  const { tag_name: tag } = release;
  if (typeof tag !== "string") return null;
  const version = tag.startsWith("v") ? tag.slice(1) : tag;
  return valid(version) !== null ? version : null;
}

function readForkVersion(release: unknown): string | null {
  if (
    typeof release === "object" &&
    release !== null &&
    "draft" in release &&
    release.draft === true
  ) {
    return null;
  }
  const version = parseLatestDesktopRelease(release);
  return version !== null && prerelease(version)?.[0] === "matchy" ? version : null;
}

export function parseNewestForkRelease(releases: unknown): string | null {
  if (!Array.isArray(releases)) return null;
  let newest: string | null = null;
  for (const release of releases) {
    const version = readForkVersion(release);
    if (version !== null && (newest === null || gt(version, newest))) newest = version;
  }
  return newest;
}

async function fetchRelease(url: string, parse: (body: unknown) => string | null) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`GitHub release request failed: ${response.status}`);
  return parse(await response.json());
}

function useReleaseFeed(
  key: string,
  url: string,
  parse: (body: unknown) => string | null,
): string | null {
  const { data } = useFetchQuery({
    queryKey: [key],
    queryFn: () => fetchRelease(url, parse),
    dataShape: "value",
    staleTimeMs: CHECK_INTERVAL_MS,
    refetchInterval: CHECK_INTERVAL_MS,
  });
  return data ?? null;
}

export function useLatestDesktopReleases(): DesktopReleases {
  const stable = useReleaseFeed(
    "latest-desktop-release",
    LATEST_DESKTOP_RELEASE_URL,
    parseLatestDesktopRelease,
  );
  const beta = useReleaseFeed(
    "newest-fork-desktop-release",
    FORK_DESKTOP_RELEASES_URL,
    parseNewestForkRelease,
  );
  return useMemo(() => ({ stable, beta }), [stable, beta]);
}
