import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { load } from "js-yaml";
import { isMainModule } from "../is-main-module.mjs";

export function assertUpdateSource(unpackedDir, { owner, repo }) {
  const configPath = path.join(unpackedDir, "resources", "app-update.yml");
  let config;
  try {
    config = load(readFileSync(configPath, "utf8")) ?? {};
  } catch (error) {
    throw new Error(`${configPath}: ${error.message}`, { cause: error });
  }

  for (const [key, expected] of Object.entries({ provider: "github", owner, repo })) {
    if (config[key] !== expected) {
      throw new Error(
        `${configPath}: ${key} is ${JSON.stringify(config[key])}, expected ${expected}`,
      );
    }
  }
  const { channel = "latest" } = config;
  if (channel !== "latest") {
    throw new Error(`${configPath}: channel is ${JSON.stringify(channel)}, expected latest`);
  }
  console.log(`Verified ${configPath} points to ${owner}/${repo} on the latest channel`);
}

if (isMainModule(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { owner: { type: "string" }, repo: { type: "string" } },
    });
    if (positionals.length !== 1 || !values.owner || !values.repo) {
      throw new Error(
        "Usage: node scripts/fork/assert-update-source.mjs <unpacked-dir> --owner <owner> --repo <repo>",
      );
    }
    assertUpdateSource(positionals[0], values);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
