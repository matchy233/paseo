import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { downloadPinned } from "../../../../scripts/lib/minisign.mjs";

const sha256 = "54445d60232ec5243699712b92b70da5e9ff2d05be3d341166c05478d1da3b20";
const url =
  "https://github.com/matchy233/paseo/releases/download/gpui-v8-sdk-14.6.202.34-node.40-win32-x64/v8-win32-x64.zip";
const cache = join(import.meta.dirname, "../node_modules/.cache");
export const windowsV8Root = join(cache, `v8-${sha256.slice(0, 16)}`);

export async function prepareWindowsV8() {
  if (process.arch !== "x64") throw new Error("Windows GPUI requires x64");
  if (existsSync(windowsV8Root)) return;
  mkdirSync(cache, { recursive: true });
  const scratch = mkdtempSync(join(cache, "v8-"));
  try {
    const archive = join(scratch, "sdk.zip");
    const staged = join(scratch, "sdk");
    writeFileSync(archive, await downloadPinned({ url, sha256 }));
    mkdirSync(staged);
    execFileSync(join(process.env.SystemRoot, "System32/tar.exe"), ["-xf", archive, "-C", staged], {
      windowsHide: true,
    });
    try {
      renameSync(staged, windowsV8Root);
    } catch (error) {
      if (!existsSync(windowsV8Root)) throw error;
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
