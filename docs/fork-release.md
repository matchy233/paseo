# Fork desktop releases

The **Fork Desktop Release** workflow builds the Windows x64 installer for `matchy233/paseo`.
Publish stable releases from `matchy`, the fork's default branch; a [beta](#beta-releases) may come
from any branch. The workflow must be on `matchy` before GitHub accepts a manual run.

## Build and publish

Run a dry build from `matchy` after the release changes land there.

```powershell
gh workflow run fork-desktop-release.yml --repo matchy233/paseo --ref matchy -f ref=matchy -f publish=false
```

Download `fork-desktop-windows-x64` from the run. Check these files before publishing.

- `release/Paseo-Setup-<version>-x64.exe` and the matching `.exe.blockmap` are present.
- `release/latest.yml` has the fork version and `rolloutHours: 0`. Its `path` and `files` point
  to the installer, and its SHA-512 matches the installer.
- `app-update.yml` has `provider: github`, `owner: matchy233`, `repo: paseo`, and `channel: latest`.
- `release/paseo-cli.tgz`, `paseo-server.tgz`, `paseo-client.tgz`, `paseo-protocol.tgz`, and
  `paseo-plugin.tgz` are present. `paseo-cli.tgz` is the one remote hosts install from the
  sidebar's **Update** action.

Once the dry run passes, run the same command with `-f publish=true` while `matchy` still points to
the checked commit, and pass the release notes as `notes`. The workflow uploads the installer,
blockmap, and `latest.yml` to a draft, writes the notes into it, then publishes it as the latest
GitHub release. Check that the latest tag matches the published run.

```powershell
gh workflow run fork-desktop-release.yml --repo matchy233/paseo --ref matchy -f ref=matchy -f publish=true -f notes="$(Get-Content -Raw notes.md)"
gh api repos/matchy233/paseo/releases/latest --jq .tag_name
```

## Release notes

The desktop app's **What's new** reads the fork's published GitHub releases, not upstream's
`CHANGELOG.md`, so a release's notes are the only place the fork's changes appear. Write them for
the changes since the previous fork release: a bullet list in the style of `CHANGELOG.md`, one
bullet per user-visible fork change. Upstream changes picked up by a rebase are covered by upstream's
changelog; mention only the upstream version the release is based on. Without `notes`, the release
keeps GitHub's generated notes, which for the fork is a single compare link.

To fix the notes of a release that is already out, edit it in place:

```powershell
gh release edit v0.18.1-matchy.2 --repo matchy233/paseo --notes-file notes.md
```

## Beta releases

Publish a beta when a change can only be checked in an installed app, such as the updater itself.
Keep one machine on **Beta** to receive them. A beta is a GitHub prerelease, which never becomes
Latest, so Stable installs do not see it. It takes the next `matchy.N`, the same sequence as
stable releases, and may be built from any branch:

```powershell
gh workflow run fork-desktop-release.yml --repo matchy233/paseo --ref matchy -f ref=<branch> -f publish=true -f prerelease=true -f notes="$(Get-Content -Raw notes.md)"
```

Once it checks out, promote the same build instead of rebuilding. Stable installs then update to it:

```powershell
gh release edit v0.18.1-matchy.3 --repo matchy233/paseo --prerelease=false --latest
```

Promote only a beta built from `matchy`; one built from a feature branch is replaced by a stable
release once the branch lands.

## Version and update channel

The build takes `X.Y.Z` from the root package version and assigns `X.Y.Z-matchy.N`. For each
`X.Y.Z`, `N` starts at 1 and increments from the highest matching fork release. The build stamps
the workspace versions, including the desktop app and its bundled daemon. The release creates
`vX.Y.Z-matchy.N`, so the version requires no commit.

**Settings → About → Release channel** picks what an install receives. **Stable** reads GitHub's
Latest release, so GitHub must list each stable fork release as a regular release even though the
version has a `-matchy.N` suffix. **Beta** takes the newest `-matchy` release, prerelease or not, so a
Beta install gets betas and stable releases alike. The fork maps Beta to electron-updater's
`matchy` channel (`packages/desktop/src/features/fork-update-channel.ts`): upstream's `beta`
channel skips every tag whose first prerelease identifier is not `alpha` or `beta`, which is every
fork tag.

The build packs the publishable internal packages the CLI installs and uploads each as a
fixed-name tarball — `paseo-cli.tgz`, `paseo-server.tgz`, `paseo-client.tgz`,
`paseo-protocol.tgz`, `paseo-plugin.tgz`. `scripts/fork/pack-cli-tarballs.mjs` ships a package
when its `packages/<name>` differs from the upstream `vX.Y.Z` tag, ignoring tests, or when it
depends on a shipped package, because the npm copy would pin that dependency to upstream's
version. The CLI always ships. The rest — currently `@getpaseo/relay` and `@getpaseo/highlight`
— stay on npm at the base version, since the host gets identical code either way. Each shipped tarball depends on its siblings by versioned URL, so one release stays
self-consistent. The CLI name is fixed across releases, so the daemon's default update source
(`packages/server/src/server/daemon-update-source.ts`, `FORK(matchy-cli-update-source)`) is the
stable URL `https://github.com/matchy233/paseo/releases/latest/download/paseo-cli.tgz`. GitHub
resolves `latest/download` to the newest non-prerelease release — the Stable channel — so the
sidebar's **Update all hosts** reinstalls the fork CLI from the latest stable release instead of
the upstream npm package. The source is configurable per daemon with `daemon.updateSource` in
`config.json` or the `PASEO_DAEMON_UPDATE_SOURCE` environment variable, and the daemon advertises
it to clients in the `server_info` message's optional `daemonUpdateSource` field.

The app offers a daemon update when the host is older than the latest release of the source it
advertises (`resolveLatestDaemonVersion` in `packages/app/src/hosts/batch-daemon-update.ts`). A
`github.com/matchy233/paseo/releases/` URL compares with the fork's GitHub Latest release. A
package spec without a URL scheme, or no source at all from an older daemon, compares with npm's
`@getpaseo/cli` latest. Any other URL has no release feed the app can read, so that host is never
offered an update; update it on the machine.

To verify an install, open `resources\app-update.yml` in the installed Paseo folder (usually
`%LOCALAPPDATA%\Programs\Paseo` for a per-user install). Compare its values with the artifact
above. Then go to **Settings → About → App updates** and select **Check**. On the current release, the app reports
that it is up to date. In `%APPDATA%\Paseo\logs\main.log`, the `[auto-updater] check completed`
entry should show the fork version as `targetVersion`.

## Updating another host's desktop app

Use the sidebar's **Update** button to update a fork desktop app on another connected host.
Its Paseo Desktop app must be running, and the host must be on a version older than the newest
release on that app's channel: GitHub Latest for Stable, the newest `-matchy` release for Beta. The
host's `server_info` reports the channel; an app or daemon too old to report it is compared as
Stable. The remote app checks its configured release channel, installs the available update, and
relaunches.

The install runs with `isSilent: true`. The fork's installer is an assisted NSIS one, so without
that flag electron-updater omits `/S` and the installer wizard opens on the remote machine and
waits for a human nobody is sitting in front of.

The remote app answers `accepted` before it installs, not after. Installing calls
`stopDesktopDaemon`, and a desktop host's daemon is the app's own child, so the connection that
would carry a later answer is gone by the time there is anything to say. Everything after that
answer arrives as `daemon.desktop_app.update.progress`: the phase it reached, each whole percent of
the download, and, when something fails, one last report carrying the error. That report is the
only way a failure after `accepted` reaches the host that asked. The asking host then watches
`server_info.version` for the new version, because its own connection dies with that daemon.

## Fork settings and rebases

GitHub Actions is enabled on the fork. **CI** and **Desktop Packages** are the enabled upstream
workflows. The fork disables **Desktop Release**, **Android APK Release**, **Docker**,
**Release Notes Sync**, **Deploy App**, **Deploy Website**, **Deploy Relay**, **Nix**,
**Nix Update Hash**, and **Desktop Rollout** in GitHub's repository settings.

Run `rg 'FORK\('` after rebasing onto upstream. `FORK(name)` marks an edit in an upstream-owned
file that the fork needs to carry forward. Run another dry build before releasing from the rebased
branch.
