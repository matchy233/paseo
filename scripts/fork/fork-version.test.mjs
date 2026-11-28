import assert from "node:assert/strict";
import test from "node:test";
import { forkVersionCore, nextForkVersion, parseForkVersion } from "./fork-version.mjs";

test("starts at one when there are no matching releases", () => {
  assert.equal(nextForkVersion("0.18.1", []), "0.18.1-matchy.1");
  assert.equal(
    nextForkVersion("0.18.1", ["v0.18.0-matchy.7", "v0.18.1", "v0.18.1-beta.1"]),
    "0.18.1-matchy.1",
  );
});

test("increments the highest release number for the current core", () => {
  assert.equal(nextForkVersion("0.18.1", ["v0.18.1-matchy.3"]), "0.18.1-matchy.4");
  assert.equal(
    nextForkVersion("0.18.1", [
      "v0.18.1-matchy.10",
      "v0.18.1-matchy.9",
      "v0.18.1-matchy.99-extra",
      "0.18.1-matchy.100",
    ]),
    "0.18.1-matchy.11",
  );
});

test("uses the stable core of an upstream beta", () => {
  assert.equal(forkVersionCore("0.19.0-beta.2"), "0.19.0");
  assert.equal(nextForkVersion("0.19.0-beta.2", ["v0.19.0-matchy.4"]), "0.19.0-matchy.5");
  assert.throws(() => forkVersionCore("0.19.0-rc.2"), /Invalid root version/);
});

test("accepts the build smoke version and rejects malformed fork versions", () => {
  assert.deepEqual(parseForkVersion("0.18.1-matchy.0"), { core: "0.18.1", sequence: 0n });
  for (const invalid of [
    "0.18.1",
    "v0.18.1-matchy.1",
    "0.18.1-beta.1",
    "0.18.1-matchy.01",
    "00.18.1-matchy.1",
    "0.18.1-matchy.1+metadata",
  ]) {
    assert.equal(parseForkVersion(invalid), null);
  }
});
