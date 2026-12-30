import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { createScript } from "node:vm";
import { verifyAsciiBundle } from "../../../scripts/gpui.mjs";
import { windowsV8Root } from "./windows-v8/prepare.mjs";
import { isMainModule } from "../../../scripts/is-main-module.mjs";
import { writeChecksums } from "../../../scripts/release-checksums.mjs";

const root = resolve(import.meta.dirname, "../../..");
const app = "Paseo-GPUI";
// Worklets creates its own Hermes runtime even when V8 runs the app bundle.
const dlls = ["ghostty-vt.dll", "hermesvm.dll", "jsi.dll", "v8.dll"];

export function verifyWindowsBinary(name, bytes) {
  assert(bytes.length >= 64 && bytes.toString("ascii", 0, 2) === "MZ", `${name}: invalid PE`);
  const pe = bytes.readUInt32LE(60);
  assert(pe + 94 <= bytes.length && bytes.readUInt32LE(pe) === 0x4550, `${name}: invalid PE`);
  assert.equal(bytes.readUInt16LE(pe + 4), 0x8664, `${name}: expected x64`);
  const optional = pe + 24;
  assert.equal(bytes.readUInt16LE(optional), 0x20b, `${name}: expected PE32+`);
  if (name.endsWith(".exe")) {
    assert.equal(bytes.readUInt16LE(optional + 68), 2, `${name}: expected Windows GUI subsystem`);
  }
}

function verifyPackage(dir) {
  const executable = readFileSync(join(dir, `${app}.exe`));
  verifyWindowsBinary(`${app}.exe`, executable);
  assert(executable.includes("v8.dll"), "Expected a V8-linked executable");
  for (const dll of dlls) verifyWindowsBinary(dll, readFileSync(join(dir, dll)));
  const ico = readFileSync(join(root, "packages/desktop/assets/icon.ico"));
  for (let index = 0; index < ico.readUInt16LE(4); index++) {
    const entry = 6 + index * 16;
    const size = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    assert(executable.includes(ico.subarray(offset, offset + size)), `Missing icon ${index}`);
  }
  const bundle = join(dir, "index.bundle");
  assert(verifyAsciiBundle(bundle) > 0, "Empty GPUI bundle");
  createScript(readFileSync(bundle, "utf8"), { filename: "index.bundle" });
  assert(readdirSync(join(dir, "assets")).length > 0, "Missing GPUI assets");
}

function stagePackage(dir, release, bundles, ghostty) {
  const deps = join(import.meta.dirname, "node_modules");
  mkdirSync(dir);
  cpSync(join(release, "react-native-gpui-paseo-gpui.exe"), join(dir, `${app}.exe`));
  for (const dll of dlls) cpSync(join(release, dll), join(dir, dll));
  cpSync(join(bundles, "paseo.bundle"), join(dir, "index.bundle"));
  cpSync(join(bundles, "assets/assets"), join(dir, "assets"), { recursive: true });
  cpSync(join(root, "LICENSE"), join(dir, "LICENSE.txt"));
  cpSync(join(ghostty, "LICENSE"), join(dir, "LICENSE-Ghostty.txt"));
  cpSync(join(deps, "react-native/LICENSE"), join(dir, "LICENSE-React-Native.txt"));
  cpSync(join(deps, "@react-native-gpui/core/LICENSE"), join(dir, "LICENSE-React-Native-GPUI.txt"));
  cpSync(join(deps, "@react-native-gpui/hermes/LICENSE"), join(dir, "LICENSE-Hermes-bridge.txt"));
  cpSync(join(deps, "@react-native-gpui/v8/LICENSE"), join(dir, "LICENSE-V8-bridge.txt"));
  for (const license of ["LICENSE-V8.txt", "LICENSE-Node.txt"]) {
    cpSync(join(windowsV8Root, license), join(dir, license));
  }
}

export async function packageWindows({ release, bundles, ghostty, output }) {
  const tar =
    process.platform === "win32" ? join(process.env.SystemRoot, "System32/tar.exe") : "tar";
  const scratch = mkdtempSync(join(tmpdir(), "paseo-win-"));
  try {
    const staged = join(scratch, app);
    const extracted = join(scratch, "verify");
    const archive = join(output, `${app}-Windows-x64.zip`);
    stagePackage(staged, release, bundles, ghostty);
    mkdirSync(extracted);
    mkdirSync(output, { recursive: true });
    execFileSync(tar, ["-acf", archive, "-C", scratch, app], { windowsHide: true });
    execFileSync(tar, ["-xf", archive, "-C", extracted], { windowsHide: true });
    const unpacked = join(extracted, app);
    verifyPackage(unpacked);
    for (const file of readdirSync(staged, { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue;
      const original = join(file.parentPath, file.name);
      const copy = join(unpacked, relative(staged, original));
      assert(readFileSync(original).equals(readFileSync(copy)), `ZIP mismatch: ${file.name}`);
    }
    await writeChecksums(output, "SHA256SUMS-Windows-x64.txt");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (isMainModule(import.meta.url)) {
  const bundles = join(root, ".artifacts/gpui");
  const target = process.env.CARGO_TARGET_DIR ?? join(import.meta.dirname, "desktop/target");
  const ghostty = execFileSync(
    process.execPath,
    [
      join(root, "packages/paseo-ghostty-terminal/scripts/prepare-libghostty-vt.mjs"),
      "x86_64-pc-windows-msvc",
    ],
    { encoding: "utf8", windowsHide: true },
  ).trim();
  await packageWindows({
    release: resolve(target, "release"),
    bundles,
    ghostty,
    output: join(bundles, "windows"),
  });
}
