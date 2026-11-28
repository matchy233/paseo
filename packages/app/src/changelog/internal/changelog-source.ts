import { useCallback, useEffect, useState } from "react";
// FORK(fork-local-updates): read the fork's GitHub releases instead of upstream CHANGELOG.md
import { useSettings } from "@/hooks/use-settings";
import { FORK_RELEASES_URL, parseForkReleases } from "./fork-releases";
import type { ChangelogRelease } from "./parse-changelog";

export type ChangelogState =
  | { status: "loading" }
  | { status: "ready"; releases: ChangelogRelease[] }
  | { status: "error" };

// Survives close/reopen so the second look paints without a spinner. The raw
// text is kept alongside the releases so an unchanged revalidation can be
// dropped: handing back an equal-but-new array would re-render every release.
let cached: { body: string; includePrereleases: boolean; releases: ChangelogRelease[] } | null =
  null;

export interface Changelog {
  state: ChangelogState;
  reload: () => void;
}

/**
 * Reads the changelog from the repository the app was built from.
 *
 * The daemon is not involved: the changelog describes the app, a phone reaching
 * a relay already has internet, and going through a host would make the notes
 * depend on which host happens to be connected.
 *
 * Every open refetches, because the whole point of opening it is a release that
 * shipped after this app started. A previous result stays on screen while that
 * happens, and survives a failed revalidation.
 */
export function useChangelog(enabled: boolean): Changelog {
  const [state, setState] = useState<ChangelogState>(readCache);
  const [attempt, setAttempt] = useState(0);
  const includePrereleases = useSettings().settings.releaseChannel === "beta";

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    setState(readCache());

    void (async () => {
      try {
        const response = await fetch(FORK_RELEASES_URL, { signal: controller.signal });
        if (!response.ok) throw new Error(`Changelog request failed: ${response.status}`);
        const body = await response.text();
        if (cached?.body === body && cached.includePrereleases === includePrereleases) return;
        const releases = parseForkReleases(JSON.parse(body), { includePrereleases });
        if (releases.length === 0) throw new Error("Changelog has no releases");
        cached = { body, includePrereleases, releases };
        setState({ status: "ready", releases });
      } catch {
        if (controller.signal.aborted) return;
        if (cached) return;
        setState({ status: "error" });
      }
    })();

    return () => controller.abort();
  }, [enabled, attempt, includePrereleases]);

  const reload = useCallback(() => {
    cached = null;
    setAttempt((value) => value + 1);
  }, []);

  return { state, reload };
}

function readCache(): ChangelogState {
  return cached ? { status: "ready", releases: cached.releases } : { status: "loading" };
}
