import { describe, expect, it } from "vitest";
import type { NativeSessionStore } from "../agent-sdk-types.js";
import { planNativeResume, resumedNatively } from "./native-resume.js";

function claudeStore(configDir: string, apiBackend = "anthropic"): NativeSessionStore {
  return { harness: "claude", configDir, apiBackend };
}

const persistence = { provider: "claude", sessionId: "sess-1" };

describe("planNativeResume", () => {
  it("hands off text when only one side can describe its session store", async () => {
    const store = claudeStore("/home/me/.claude");
    for (const [source, target] of [
      [store, undefined],
      [undefined, store],
    ] as const) {
      expect(
        await planNativeResume({ source, target, persistence, toProvider: "codex", cwd: "/repo" }),
      ).toEqual({ kind: "text_handoff", reason: "unsupported" });
    }
  });

  it("hands off text when the source agent has no session yet", async () => {
    const decision = await planNativeResume({
      source: claudeStore("/home/me/.claude"),
      target: claudeStore("/home/me/.claude.tesla"),
      persistence: null,
      toProvider: "claude-tesla",
      cwd: "/repo",
    });
    expect(decision).toEqual({ kind: "text_handoff", reason: "no_session" });
  });

  it("hands off text between accounts on different API backends", async () => {
    const decision = await planNativeResume({
      source: claudeStore("/home/me/.claude"),
      target: claudeStore("/home/me/.claude.zai", "https://api.z.ai/api/anthropic"),
      persistence,
      toProvider: "claude-zai",
      cwd: "/repo",
    });
    expect(decision).toEqual({ kind: "text_handoff", reason: "different_api_backend" });
  });
});

describe("resumedNatively", () => {
  it("is true only for a provider switch marker that resumed natively", () => {
    const marker = {
      type: "provider_switch" as const,
      fromProvider: "claude",
      toProvider: "claude-tesla",
      context: { includedItems: 0, truncated: false, charCount: 0, budgetChars: 100_000 },
    };
    expect(resumedNatively({ ...marker, handoffMode: "native_resume" })).toBe(true);
    expect(resumedNatively({ ...marker, handoffMode: "text_handoff" })).toBe(false);
    expect(resumedNatively(marker)).toBe(false);
    expect(resumedNatively(undefined)).toBe(false);
  });
});
