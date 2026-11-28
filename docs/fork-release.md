# Fork desktop releases

The **Fork Desktop Release** workflow builds the Windows x64 installer for `matchy233/paseo`.
Publish from `matchy`, the fork's default branch. The workflow must be on that branch before
GitHub accepts a manual run.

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

## Version and update channel

The build takes `X.Y.Z` from the root package version and assigns `X.Y.Z-matchy.N`. For each
`X.Y.Z`, `N` starts at 1 and increments from the highest matching fork release. The build stamps
the workspace versions, including the desktop app and its bundled daemon. The release creates
`vX.Y.Z-matchy.N`, so the version requires no commit.

In the installed app, go to **Settings → About** and set **Release channel** to **Stable**. The updater reads
`latest.yml` from the fork's latest GitHub release. GitHub must list that release as a regular
release even though the version has a `-matchy.N` suffix. The app's Beta channel looks for beta
updates and skips `matchy` tags.

To verify an install, open `resources\app-update.yml` in the installed Paseo folder (usually
`%LOCALAPPDATA%\Programs\Paseo` for a per-user install). Compare its values with the artifact
above. Then go to **Settings → About → App updates** and select **Check**. On the current release, the app reports
that it is up to date. In `%APPDATA%\Paseo\logs\main.log`, the `[auto-updater] check completed`
entry should show the fork version as `targetVersion`.

## Fork settings and rebases

GitHub Actions is enabled on the fork. **CI** and **Desktop Packages** are the enabled upstream
workflows. The fork disables **Desktop Release**, **Android APK Release**, **Docker**,
**Release Notes Sync**, **Deploy App**, **Deploy Website**, **Deploy Relay**, **Nix**,
**Nix Update Hash**, and **Desktop Rollout** in GitHub's repository settings.

Run `rg 'FORK\('` after rebasing onto upstream. `FORK(name)` marks an edit in an upstream-owned
file that the fork needs to carry forward. Run another dry build before releasing from the rebased
branch.
