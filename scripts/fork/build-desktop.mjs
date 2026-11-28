import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertUpdateSource } from "./assert-update-source.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const windows = process.platform === "win32";

execFileSync(
  windows ? "npm.cmd" : "npm",
  [
    "run",
    "build:desktop",
    "--",
    "--publish",
    "never",
    // Without explicit targets, electron-builder uses both architectures from the YAML.
    "--win",
    "nsis",
    "zip",
    "--x64",
    "-c.publish.channel=latest",
    "-c.publish.releaseType=release",
  ],
  { cwd: root, shell: windows, stdio: "inherit" },
);

assertUpdateSource(path.join(root, "packages", "desktop", "release", "win-unpacked"), {
  owner: "matchy233",
  repo: "paseo",
});
