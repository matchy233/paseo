import { resolveDaemonVersion } from "./daemon-version.js";

export function defaultDaemonUpdateSource(): string {
  // FORK(matchy-cli-update-source): install the fork CLI tarball from the matching GitHub
  // release instead of the upstream npm package. The release publishes
  // getpaseo-cli-<version>.tgz alongside the desktop installer.
  const version = resolveDaemonVersion();
  return `https://github.com/matchy233/paseo/releases/download/v${version}/getpaseo-cli-${version}.tgz`;
}
