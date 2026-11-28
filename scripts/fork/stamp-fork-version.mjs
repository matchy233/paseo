import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseForkVersion } from "./fork-version.mjs";

const [version, ...extraArgs] = process.argv.slice(2);
if (extraArgs.length || !parseForkVersion(version)) {
  console.error("Usage: node scripts/fork/stamp-fork-version.mjs <X.Y.Z-matchy.N>");
  process.exit(1);
}

const rootPackagePath = new URL("../../package.json", import.meta.url);
const rootPackage = JSON.parse(readFileSync(rootPackagePath, "utf8"));
rootPackage.version = version;
writeFileSync(rootPackagePath, `${JSON.stringify(rootPackage, null, 2)}\n`);

const syncScript = fileURLToPath(new URL("../sync-workspace-versions.mjs", import.meta.url));
execFileSync(process.execPath, [syncScript], { stdio: "inherit" });
