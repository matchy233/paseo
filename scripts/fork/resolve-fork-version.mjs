import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { nextForkVersion } from "./fork-version.mjs";

const repo = process.env.REPO || process.env.GITHUB_REPOSITORY || "matchy233/paseo";
const { version } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);
const releases = JSON.parse(
  execFileSync("gh", ["release", "list", "--repo", repo, "--json", "tagName", "--limit", "200"], {
    encoding: "utf8",
  }),
);

console.log(
  nextForkVersion(
    version,
    releases.map(({ tagName }) => tagName),
  ),
);
