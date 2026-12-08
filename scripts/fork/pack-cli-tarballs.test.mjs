import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  assetName,
  filterChangedPaths,
  internalDependencyNames,
  isTestFile,
  partitionShipped,
  reachableInternalPackages,
  rewriteDependencies,
  shortName,
  siblingUrl,
} from "./pack-cli-tarballs.mjs";

test("names assets from the package short name", () => {
  assert.equal(shortName("@getpaseo/cli"), "cli");
  assert.equal(assetName("@getpaseo/server"), "paseo-server.tgz");
  assert.throws(() => shortName("cli"), /Not an internal package/);
});

test("drops test files from a change list", () => {
  const changed = [
    "src/cli.ts",
    "src/cli.test.ts",
    "src/cli.spec.tsx",
    "tests/run-all.ts",
    "src/test-utils/fixture.ts",
    "src/foo.test.mjs",
  ];
  assert.deepEqual(filterChangedPaths(changed), ["src/cli.ts"]);
  assert.equal(isTestFile("src/tests/foo.ts"), true);
  assert.equal(isTestFile("src/foo.test.js"), true);
  assert.equal(isTestFile("src/foo.ts"), false);
});

test("collects internal dependency names across dependency sections", () => {
  const pkg = {
    dependencies: { "@getpaseo/client": "0.18.1", ws: "^8.0.0" },
    peerDependencies: { "@getpaseo/protocol": "0.18.1" },
    optionalDependencies: { "@getpaseo/relay": "0.18.1" },
    devDependencies: { "@getpaseo/app": "0.18.1" },
  };
  assert.deepEqual(internalDependencyNames(pkg).sort(), [
    "@getpaseo/client",
    "@getpaseo/protocol",
    "@getpaseo/relay",
  ]);
});

test("walks the internal dependency graph from the CLI", () => {
  const packages = {
    "@getpaseo/cli": { dependencies: { "@getpaseo/server": "0.18.1" } },
    "@getpaseo/server": { dependencies: { "@getpaseo/client": "0.18.1" } },
    "@getpaseo/client": { peerDependencies: { "@getpaseo/plugin": "0.18.1" } },
    "@getpaseo/plugin": {},
    "@getpaseo/unrelated": {},
  };
  assert.deepEqual(
    reachableInternalPackages(packages, "@getpaseo/cli").sort(),
    ["@getpaseo/cli", "@getpaseo/client", "@getpaseo/plugin", "@getpaseo/server"].sort(),
  );
});

test("partitions changed packages into shipped and npm", () => {
  const packages = {
    "@getpaseo/cli": { dependencies: { "@getpaseo/relay": "0.18.1" } },
    "@getpaseo/relay": {},
  };
  const changedPathsByPackage = { "@getpaseo/cli": ["src/cli.ts"] };
  assert.deepEqual(partitionShipped(packages, "@getpaseo/cli", changedPathsByPackage), {
    shipped: ["@getpaseo/cli"],
    fromNpm: ["@getpaseo/relay"],
  });
});

test("ships an unchanged package whose internal dependency ships", () => {
  const packages = {
    "@getpaseo/cli": { dependencies: { "@getpaseo/server": "0.20.1" } },
    "@getpaseo/server": { dependencies: { "@getpaseo/client": "0.20.1" } },
    "@getpaseo/client": { dependencies: { "@getpaseo/relay": "0.20.1" } },
    "@getpaseo/relay": {},
  };
  const changedPathsByPackage = { "@getpaseo/client": ["src/client.ts"] };
  assert.deepEqual(partitionShipped(packages, "@getpaseo/cli", changedPathsByPackage), {
    shipped: ["@getpaseo/cli", "@getpaseo/server", "@getpaseo/client"],
    fromNpm: ["@getpaseo/relay"],
  });
});

test("ships the CLI even when no package differs from upstream", () => {
  const packages = {
    "@getpaseo/cli": { dependencies: { "@getpaseo/relay": "0.20.1" } },
    "@getpaseo/relay": {},
  };
  assert.deepEqual(partitionShipped(packages, "@getpaseo/cli", {}), {
    shipped: ["@getpaseo/cli"],
    fromNpm: ["@getpaseo/relay"],
  });
});

test("joins sibling tarball URLs and strips a trailing slash", () => {
  assert.equal(
    siblingUrl(
      "https://github.com/matchy233/paseo/releases/download/v0.18.1-matchy.1",
      "@getpaseo/server",
    ),
    "https://github.com/matchy233/paseo/releases/download/v0.18.1-matchy.1/paseo-server.tgz",
  );
  assert.equal(
    siblingUrl("file:///tmp/release/", "@getpaseo/cli"),
    "file:///tmp/release/paseo-cli.tgz",
  );
});

test("rewrites shipped deps to tarball URLs and npm deps to the base version", () => {
  const pkg = {
    dependencies: {
      "@getpaseo/server": "0.18.1-matchy.1",
      "@getpaseo/client": "0.18.1-matchy.1",
      "@getpaseo/relay": "0.18.1-matchy.1",
      ws: "^8.0.0",
    },
    devDependencies: { "@getpaseo/app": "*" },
  };
  const rewritten = rewriteDependencies(pkg, {
    shipped: ["@getpaseo/server", "@getpaseo/client"],
    fromNpm: ["@getpaseo/relay"],
    baseVersion: "0.18.1",
    baseUrl: "https://github.com/matchy233/paseo/releases/download/v0.18.1-matchy.1",
  });
  assert.deepEqual(rewritten.dependencies, {
    "@getpaseo/server":
      "https://github.com/matchy233/paseo/releases/download/v0.18.1-matchy.1/paseo-server.tgz",
    "@getpaseo/client":
      "https://github.com/matchy233/paseo/releases/download/v0.18.1-matchy.1/paseo-client.tgz",
    "@getpaseo/relay": "0.18.1",
    ws: "^8.0.0",
  });
  assert.deepEqual(rewritten.devDependencies, { "@getpaseo/app": "*" });
});

test("requires a base URL", () => {
  const script = fileURLToPath(new URL("./pack-cli-tarballs.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Usage:/);
});
