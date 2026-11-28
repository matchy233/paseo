import { describe, expect, it } from "vitest";

import { discoverSshConfigAliases } from "./discover.js";

function fakeFiles(files: Record<string, string>) {
  return {
    readFile: (path: string) => files[path] ?? null,
    listDirectory: (path: string) =>
      Object.keys(files)
        .filter((file) => file.startsWith(`${path}/`) && !file.slice(path.length + 1).includes("/"))
        .map((file) => file.slice(path.length + 1)),
  };
}

describe("discoverSshConfigAliases", () => {
  it("lists concrete Host aliases from the config and the files it includes", () => {
    const files = fakeFiles({
      "/home/me/.ssh/config": [
        "Include ~/.ssh/config.local",
        "Include config.d/*",
        "",
        "Host hermes",
        "  HostName 91.99.69.202",
        "Host dev-box dev-box.alt",
        "host=lowercase-keyword",
        "Host *.internal !bastion",
        "Host *",
        "  ServerAliveInterval 30",
      ].join("\n"),
      "/home/me/.ssh/config.local": "Host matchy-desktop-wsl\n  Port 2222\n",
      "/home/me/.ssh/config.d/work": "Host work-vm\n",
      "/home/me/.ssh/config.d/old": "Host hermes\n",
    });

    expect(discoverSshConfigAliases({ homeDirectory: "/home/me", ...files })).toEqual([
      "dev-box",
      "dev-box.alt",
      "hermes",
      "lowercase-keyword",
      "matchy-desktop-wsl",
      "work-vm",
    ]);
  });

  it("returns nothing without a config and survives include cycles", () => {
    expect(discoverSshConfigAliases({ homeDirectory: "/home/me", ...fakeFiles({}) })).toEqual([]);
    const cyclic = fakeFiles({ "/home/me/.ssh/config": "Include config\nHost a\n" });
    expect(discoverSshConfigAliases({ homeDirectory: "/home/me", ...cyclic })).toEqual(["a"]);
  });
});
