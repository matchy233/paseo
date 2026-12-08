import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isMainModule } from "../is-main-module.mjs";
import { parseForkVersion } from "./fork-version.mjs";

export const PACKAGE_PREFIX = "@getpaseo/";
export const CLI_PACKAGE = "@getpaseo/cli";
const UPSTREAM_URL = "https://github.com/getpaseo/paseo.git";
const DEPENDENCY_SECTIONS = ["dependencies", "peerDependencies", "optionalDependencies"];

export function shortName(packageName) {
  if (!packageName.startsWith(PACKAGE_PREFIX)) {
    throw new Error(`Not an internal package: ${packageName}`);
  }
  return packageName.slice(PACKAGE_PREFIX.length);
}

export function assetName(packageName) {
  return `paseo-${shortName(packageName)}.tgz`;
}

export function isTestFile(relativePath) {
  const segments = relativePath.split(/[\\/]/);
  if (segments.includes("tests") || segments.includes("test-utils")) {
    return true;
  }
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(segments[segments.length - 1]);
}

export function filterChangedPaths(paths) {
  return paths.filter((relativePath) => !isTestFile(relativePath));
}

export function internalDependencyNames(pkg) {
  const names = new Set();
  for (const section of DEPENDENCY_SECTIONS) {
    for (const name of Object.keys(pkg[section] ?? {})) {
      if (name.startsWith(PACKAGE_PREFIX)) {
        names.add(name);
      }
    }
  }
  return [...names];
}

export function reachableInternalPackages(packages, entry) {
  const reachable = new Set();
  const queue = [entry];
  while (queue.length > 0) {
    const name = queue.pop();
    if (reachable.has(name)) {
      continue;
    }
    reachable.add(name);
    const pkg = packages[name];
    if (!pkg) {
      continue;
    }
    for (const dependency of internalDependencyNames(pkg)) {
      if (packages[dependency] && !reachable.has(dependency)) {
        queue.push(dependency);
      }
    }
  }
  return [...reachable];
}

// A package taken from npm pins its internal dependencies to upstream's versions, so anything that
// depends on a shipped package ships too. The CLI always ships: the daemon's update source is the
// fixed `paseo-cli.tgz` asset of the latest release.
export function partitionShipped(packages, entry, changedPathsByPackage) {
  const reachable = reachableInternalPackages(packages, entry);
  const shipped = new Set(
    reachable.filter((name) => name === entry || (changedPathsByPackage[name] ?? []).length > 0),
  );
  let grew = true;
  while (grew) {
    grew = false;
    for (const name of reachable) {
      if (shipped.has(name)) {
        continue;
      }
      if (
        internalDependencyNames(packages[name] ?? {}).some((dependency) => shipped.has(dependency))
      ) {
        shipped.add(name);
        grew = true;
      }
    }
  }
  return {
    shipped: reachable.filter((name) => shipped.has(name)),
    fromNpm: reachable.filter((name) => !shipped.has(name)),
  };
}

export function siblingUrl(baseUrl, packageName) {
  return `${baseUrl.replace(/\/+$/, "")}/${assetName(packageName)}`;
}

export function rewriteDependencies(pkg, { shipped, fromNpm, baseVersion, baseUrl }) {
  const shippedSet = new Set(shipped);
  const fromNpmSet = new Set(fromNpm);
  const rewritten = { ...pkg };
  for (const section of DEPENDENCY_SECTIONS) {
    const dependencies = rewritten[section];
    if (!dependencies) {
      continue;
    }
    const next = {};
    for (const [name, range] of Object.entries(dependencies)) {
      if (shippedSet.has(name)) {
        next[name] = siblingUrl(baseUrl, name);
      } else if (fromNpmSet.has(name)) {
        next[name] = baseVersion;
      } else {
        next[name] = range;
      }
    }
    rewritten[section] = next;
  }
  return rewritten;
}

function loadWorkspacePackages(rootDir) {
  const rootPackage = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const packages = {};
  for (const workspace of rootPackage.workspaces ?? []) {
    const packagePath = path.join(rootDir, workspace, "package.json");
    if (!existsSync(packagePath)) {
      continue;
    }
    const pkg = JSON.parse(readFileSync(packagePath, "utf8"));
    if (pkg.private === true || !pkg.name?.startsWith(PACKAGE_PREFIX)) {
      continue;
    }
    packages[pkg.name] = { ...pkg, path: workspace };
  }
  return packages;
}

function ensureUpstreamTag(rootDir, tag, upstream) {
  try {
    execFileSync("git", ["rev-parse", "--verify", `refs/tags/${tag}`], {
      cwd: rootDir,
      stdio: "ignore",
    });
    return;
  } catch {
    const result = spawnSync(
      "git",
      ["fetch", "--no-tags", "--depth", "1", upstream, `refs/tags/${tag}:refs/tags/${tag}`],
      { cwd: rootDir, stdio: "inherit" },
    );
    if (result.status !== 0) {
      throw new Error(
        `Upstream tag ${tag} is missing from ${upstream}; cannot decide which packages differ.`,
      );
    }
  }
}

function changedPathsForPackage(rootDir, tag, packagePath) {
  const output = execFileSync("git", ["diff", "--name-only", tag, "HEAD", "--", packagePath], {
    cwd: rootDir,
    encoding: "utf8",
  });
  return output.split("\n").filter(Boolean);
}

function copyPackage(sourceDir, destinationDir) {
  cpSync(sourceDir, destinationDir, {
    recursive: true,
    filter: (source) =>
      path.basename(source) !== "node_modules" && path.basename(source) !== ".git",
  });
}

function packPackage(rootDir, pkg, { baseUrl, baseVersion, shipped, fromNpm, outputDir }) {
  const sourceDir = path.join(rootDir, pkg.path);
  if (!existsSync(path.join(sourceDir, "dist"))) {
    throw new Error(
      `${pkg.name} has no dist directory. Run "npm run build:server" before packing the fork tarballs.`,
    );
  }
  const stagedDir = mkdtempSync(path.join(tmpdir(), `paseo-${shortName(pkg.name)}-`));
  try {
    copyPackage(sourceDir, stagedDir);
    const stagedPackage = rewriteDependencies(pkg, { shipped, fromNpm, baseVersion, baseUrl });
    writeFileSync(
      path.join(stagedDir, "package.json"),
      `${JSON.stringify(stagedPackage, null, 2)}\n`,
    );

    const command = process.platform === "win32" ? "npm.cmd" : "npm";
    const result = spawnSync(
      command,
      ["pack", "--ignore-scripts", "--pack-destination", outputDir],
      {
        cwd: stagedDir,
        shell: process.platform === "win32",
        stdio: "inherit",
      },
    );
    if (result.status !== 0) {
      throw new Error(`npm pack failed for ${pkg.name}`);
    }

    const packedName = `getpaseo-${shortName(pkg.name)}-${pkg.version}.tgz`;
    const packedPath = path.join(outputDir, packedName);
    if (!existsSync(packedPath)) {
      throw new Error(`npm pack produced no ${packedName} in ${outputDir}`);
    }
    renameSync(packedPath, path.join(outputDir, assetName(pkg.name)));
  } finally {
    rmSync(stagedDir, { recursive: true, force: true });
  }
}

function resolveForkVersion(rootDir, cliVersion) {
  const version =
    cliVersion ?? JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8")).version;
  const parsed = parseForkVersion(version);
  if (!parsed) {
    throw new Error(`Expected a fork version of the form X.Y.Z-matchy.N, got "${version}".`);
  }
  return { version, core: parsed.core };
}

function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: false,
    options: {
      "base-url": { type: "string" },
      output: { type: "string" },
      "fork-version": { type: "string" },
      upstream: { type: "string" },
    },
  });
  if (positionals.length > 0 || !values["base-url"]) {
    throw new Error(
      "Usage: node scripts/fork/pack-cli-tarballs.mjs --base-url <url> [--output <dir>] [--fork-version <X.Y.Z-matchy.N>] [--upstream <git-url>]",
    );
  }

  const rootDir = fileURLToPath(new URL("../../", import.meta.url));
  const { core } = resolveForkVersion(rootDir, values["fork-version"]);
  const upstream = values.upstream ?? UPSTREAM_URL;
  const outputDir = path.resolve(
    values.output ?? path.join(rootDir, "fork-desktop-artifact", "release"),
  );
  const tag = `v${core}`;

  mkdirSync(outputDir, { recursive: true });
  ensureUpstreamTag(rootDir, tag, upstream);

  const packages = loadWorkspacePackages(rootDir);
  const reachable = reachableInternalPackages(packages, CLI_PACKAGE);
  const changedPathsByPackage = {};
  for (const name of reachable) {
    changedPathsByPackage[name] = filterChangedPaths(
      changedPathsForPackage(rootDir, tag, packages[name].path),
    );
  }
  const { shipped, fromNpm } = partitionShipped(packages, CLI_PACKAGE, changedPathsByPackage);

  console.log(
    `Base version ${core}; shipping ${shipped.length} packages, taking ${fromNpm.length} from npm`,
  );
  for (const name of shipped) {
    console.log(`- ${name} -> ${assetName(name)}`);
  }
  for (const name of fromNpm) {
    console.log(`- ${name} stays on npm at ${core}`);
  }

  for (const name of shipped) {
    packPackage(rootDir, packages[name], {
      baseUrl: values["base-url"],
      baseVersion: core,
      shipped,
      fromNpm,
      outputDir,
    });
  }
}

if (isMainModule(import.meta.url)) {
  try {
    run();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
