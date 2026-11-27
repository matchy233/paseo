import { describe, expect, it } from "vitest";
import { resolveUsagePluginTarget } from "./plugin-target";

const on = (serverId: string) => ({ serverId });

describe("resolveUsagePluginTarget", () => {
  it("has no target when the plugin is installed on no host", () => {
    expect(resolveUsagePluginTarget([], "host-a")).toBeNull();
  });

  it("prefers the host the user is on", () => {
    expect(resolveUsagePluginTarget([on("host-a"), on("host-b")], "host-b")).toEqual({
      serverId: "host-b",
    });
  });

  it("falls back to the first host that has it when the current host does not", () => {
    expect(resolveUsagePluginTarget([on("host-a"), on("host-b")], "host-c")).toEqual({
      serverId: "host-a",
    });
  });

  it("uses the first host that has it when there is no current host", () => {
    expect(resolveUsagePluginTarget([on("host-a"), on("host-b")], null)).toEqual({
      serverId: "host-a",
    });
  });
});
