export function defaultDaemonUpdateSource(): string {
  // FORK(matchy-cli-update-source): install the fork CLI from the release's fixed-name
  // tarball instead of the upstream npm package. GitHub's latest/download URL resolves to
  // the newest non-prerelease release, matching the Stable channel.
  return "https://github.com/matchy233/paseo/releases/latest/download/paseo-cli.tgz";
}
