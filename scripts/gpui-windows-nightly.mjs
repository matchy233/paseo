import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const statePath = ".github/gpui-windows-upstream.json";
const upstream = "getpaseo/paseo";

function hasMacAssets({ draft, published_at, tag_name, assets }) {
  if (draft || !published_at || !/^v\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$/.test(tag_name))
    return false;
  const version = tag_name.slice(1);
  const names = new Set(assets.map((asset) => asset.name));
  const prefix = "Paseo-GPUI-NATIVE-EXPERIMENTAL";
  return (
    names.has(`${prefix}-macOS-arm64-${version}.dmg`) &&
    names.has(`${prefix}-SHA256SUMS-${version}.txt`)
  );
}

export function latestGpuiNightly(releases) {
  return releases
    .filter(hasMacAssets)
    .sort((a, b) => b.published_at.localeCompare(a.published_at))[0]?.tag_name;
}

export function planWindowsRelease(state, tag, published) {
  if (!tag) return;
  const sync = tag !== state.observed;
  const version = !sync && state.preview ? `preview-${state.commit.slice(0, 9)}` : tag.slice(1);
  const release = `gpui-windows-${version}`;
  if (!published.includes(release)) return { release, sync };
}

function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function stageUpstream(cwd, base, next) {
  if (git(cwd, "merge-base", base, next) !== base) {
    throw new Error("Previous GPUI source must be an ancestor of the new Nightly");
  }
  const directory = mkdtempSync(join(tmpdir(), "gpui-sync-"));
  try {
    const patch = join(directory, "upstream.patch");
    // Keep the token-bearing workflow and its entry point under fork control.
    git(
      cwd,
      "diff",
      "--binary",
      "--full-index",
      "--no-renames",
      `--output=${patch}`,
      base,
      next,
      "--",
      ".",
      ":(exclude).github/workflows",
      `:(exclude)${statePath}`,
      ":(exclude)scripts/gpui-windows-nightly.mjs",
    );
    git(cwd, "apply", "--index", "--3way", "--allow-empty", patch);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function syncNightly(state, tag) {
  const cwd = process.cwd();
  git(
    cwd,
    "fetch",
    "--no-tags",
    `https://github.com/${upstream}.git`,
    `refs/tags/${tag}`,
    state.commit,
  );
  const commit = git(cwd, "rev-parse", "FETCH_HEAD^{commit}");
  stageUpstream(cwd, state.commit, commit);
  writeFileSync(statePath, `${JSON.stringify({ commit, observed: tag }, null, 2)}\n`);
  git(cwd, "add", "--", statePath);
  return commit;
}

function fetchReleases(repo) {
  return JSON.parse(
    execFileSync("gh", ["api", `repos/${repo}/releases?per_page=30`], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
}

function main() {
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  const tag = latestGpuiNightly(fetchReleases(upstream));
  const published = fetchReleases(process.env.GITHUB_REPOSITORY)
    .filter((release) => !release.draft)
    .map((release) => release.tag_name);
  const plan = planWindowsRelease(state, tag, published);
  if (!plan) return;
  const source = plan.sync ? syncNightly(state, tag) : state.commit;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `release=${plan.release}\nsource=${source}\nsync=${plan.sync}\nnightly=${tag}\n`,
  );
}

if (import.meta.main) main();
