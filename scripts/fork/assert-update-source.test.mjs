import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./assert-update-source.mjs", import.meta.url));
const forkFeed = "provider: github\nowner: matchy233\nrepo: paseo\n";

function runCheck(t, yaml) {
  const dir = mkdtempSync(path.join(tmpdir(), "paseo update source "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const resources = path.join(dir, "resources");
  mkdirSync(resources);
  if (yaml !== undefined) {
    writeFileSync(path.join(resources, "app-update.yml"), yaml);
  }
  return spawnSync(process.execPath, [script, dir, "--owner", "matchy233", "--repo", "paseo"], {
    encoding: "utf8",
  });
}

test("accepts the fork feed with the default or explicit latest channel", (t) => {
  for (const yaml of [forkFeed, `${forkFeed}channel: latest\n`]) {
    const result = runCheck(t, yaml);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /matchy233\/paseo/);
  }
});

test("requires an unpacked directory and an expected owner and repo", () => {
  for (const args of [[], ["win-unpacked"], ["win-unpacked", "--owner", "matchy233"]]) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Usage:/);
  }
});

for (const [name, yaml, error] of [
  ["the upstream owner", forkFeed.replace("matchy233", "getpaseo"), /owner.*getpaseo.*matchy233/],
  ["another repo", forkFeed.replace("paseo", "other"), /repo.*other.*paseo/],
  ["another provider", forkFeed.replace("github", "generic"), /provider.*generic.*github/],
  ["a custom channel", `${forkFeed}channel: matchy\n`, /channel.*matchy.*latest/],
  ["an empty channel", `${forkFeed}channel:\n`, /channel.*null.*latest/],
  ["a missing file", undefined, /app-update\.yml.*ENOENT/],
  ["an empty file", "", /provider.*undefined.*github/],
  ["malformed YAML", "provider: [\n", /app-update\.yml/],
]) {
  test(`rejects ${name}`, (t) => {
    const result = runCheck(t, yaml);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, error);
  });
}
