import { readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import { ipcMain } from "electron";

import { discoverSshConfigAliases } from "./discover.js";

function readFile(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function listDirectory(path: string): string[] {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

export function registerSshHostHandlers(): void {
  ipcMain.handle("paseo:ssh:discoverHosts", () =>
    discoverSshConfigAliases({
      homeDirectory: os.homedir().replaceAll("\\", "/"),
      readFile,
      listDirectory,
    }),
  );
}
