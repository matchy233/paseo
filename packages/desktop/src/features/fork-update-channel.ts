import type { AppReleaseChannel } from "./app-update-rollout.js";

export interface UpdaterChannel {
  allowPrerelease: boolean;
  channel: string;
}

// electron-updater's GitHub provider skips tags whose first prerelease identifier is not
// alpha/beta unless it equals `channel`. Fork tags are vX.Y.Z-matchy.N, so Beta must use
// "matchy"; it then takes the newest -matchy release, including GitHub prereleases.
// The matchy.yml lookup 404s and falls back to latest.yml. Stable reads GitHub's Latest
// release, which never is a prerelease. See docs/fork-release.md.
export function updaterChannelFor(releaseChannel: AppReleaseChannel): UpdaterChannel {
  return releaseChannel === "beta"
    ? { allowPrerelease: true, channel: "matchy" }
    : { allowPrerelease: false, channel: "latest" };
}
