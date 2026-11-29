import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { claudeProjectDir } from "./project-dir.js";
import {
  applyClaudeSessionTransfer,
  describeClaudeSessionStore,
  planClaudeSessionTransfer,
} from "./session-transfer.js";

function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFile(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

async function seedSession(input: { configDir: string; cwd: string; sessionId: string }) {
  const projectDir = await claudeProjectDir(input.cwd, { configDir: input.configDir });
  const transcript = path.join(projectDir, `${input.sessionId}.jsonl`);
  writeFile(transcript, '{"type":"user","message":"Analyze auth.ts"}\n');
  writeFile(
    path.join(projectDir, input.sessionId, "subagents", "agent-a1.jsonl"),
    '{"type":"user","message":"Explore"}\n',
  );
  writeFile(
    path.join(input.configDir, "file-history", input.sessionId, "auth.ts@v1"),
    "export {}\n",
  );
  return { projectDir, transcript };
}

describe("describeClaudeSessionStore", () => {
  it("reads the config dir from CLAUDE_CONFIG_DIR", async () => {
    const configDir = tempDir("claude-store-");
    const store = await describeClaudeSessionStore({ CLAUDE_CONFIG_DIR: configDir });
    expect(store).toMatchObject({ harness: "claude", configDir });
  });

  it("gives two accounts on the Anthropic API the same backend", async () => {
    const work = await describeClaudeSessionStore({ CLAUDE_CONFIG_DIR: tempDir("claude-work-") });
    const home = await describeClaudeSessionStore({ CLAUDE_CONFIG_DIR: tempDir("claude-home-") });
    expect(work.apiBackend).toBe(home.apiBackend);
  });

  it("tells apart a config dir whose settings point Claude Code at another API", async () => {
    const zaiDir = tempDir("claude-zai-");
    writeFile(
      path.join(zaiDir, "settings.json"),
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: "https://api.z.ai/api/anthropic" } }),
    );
    const anthropic = await describeClaudeSessionStore({
      CLAUDE_CONFIG_DIR: tempDir("claude-anthropic-"),
    });
    const zai = await describeClaudeSessionStore({ CLAUDE_CONFIG_DIR: zaiDir });
    expect(zai.apiBackend).not.toBe(anthropic.apiBackend);
  });

  it("tells apart a launch env that routes Claude Code through Bedrock", async () => {
    const configDir = tempDir("claude-bedrock-");
    const direct = await describeClaudeSessionStore({ CLAUDE_CONFIG_DIR: configDir });
    const bedrock = await describeClaudeSessionStore({
      CLAUDE_CONFIG_DIR: configDir,
      CLAUDE_CODE_USE_BEDROCK: "1",
    });
    expect(bedrock.apiBackend).not.toBe(direct.apiBackend);
  });

  it("ignores a settings env value that is not a string", async () => {
    const configDir = tempDir("claude-odd-settings-");
    writeFile(
      path.join(configDir, "settings.json"),
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: 42 } }),
    );
    const odd = await describeClaudeSessionStore({ CLAUDE_CONFIG_DIR: configDir });
    const plain = await describeClaudeSessionStore({
      CLAUDE_CONFIG_DIR: tempDir("claude-plain-"),
    });
    expect(odd.apiBackend).toBe(plain.apiBackend);
  });
});

describe("planClaudeSessionTransfer", () => {
  it("finds nothing to resume when the source has no transcript", async () => {
    const plan = await planClaudeSessionTransfer({
      sourceConfigDir: tempDir("claude-src-"),
      targetConfigDir: tempDir("claude-dst-"),
      sessionId: "11111111-2222-3333-4444-555555555555",
      cwd: tempDir("claude-cwd-"),
    });
    expect(plan).toBeNull();
  });

  it("refuses a session id that is not a plain file name", async () => {
    const sourceConfigDir = tempDir("claude-src-");
    const cwd = tempDir("claude-cwd-");
    await seedSession({ configDir: sourceConfigDir, cwd, sessionId: "abc" });
    const plan = await planClaudeSessionTransfer({
      sourceConfigDir,
      targetConfigDir: tempDir("claude-dst-"),
      sessionId: "../abc",
      cwd,
    });
    expect(plan).toBeNull();
  });

  it("copies nothing when both providers share one config dir", async () => {
    const configDir = tempDir("claude-shared-");
    const cwd = tempDir("claude-cwd-");
    await seedSession({ configDir, cwd, sessionId: "sess-1" });
    const plan = await planClaudeSessionTransfer({
      sourceConfigDir: configDir,
      targetConfigDir: path.join(configDir, "."),
      sessionId: "sess-1",
      cwd,
    });
    expect(plan).toEqual({ kind: "shared" });
  });

  it("copies the transcript, its subagent transcripts and file history to the other account", async () => {
    const sourceConfigDir = tempDir("claude-tesla-");
    const targetConfigDir = tempDir("claude-default-");
    const cwd = tempDir("claude-cwd-");
    const { projectDir } = await seedSession({ configDir: sourceConfigDir, cwd, sessionId: "s1" });

    const plan = await planClaudeSessionTransfer({
      sourceConfigDir,
      targetConfigDir,
      sessionId: "s1",
      cwd,
    });
    expect(plan?.kind).toBe("copy");
    await applyClaudeSessionTransfer(plan!);

    const targetProject = path.join(targetConfigDir, "projects", path.basename(projectDir));
    expect(readFileSync(path.join(targetProject, "s1.jsonl"), "utf8")).toContain("Analyze auth.ts");
    expect(
      readFileSync(path.join(targetProject, "s1", "subagents", "agent-a1.jsonl"), "utf8"),
    ).toContain("Explore");
    expect(existsSync(path.join(targetConfigDir, "file-history", "s1", "auth.ts@v1"))).toBe(true);
  });

  it("replaces an older copy from an earlier switch, and keeps it when the resume is undone", async () => {
    const sourceConfigDir = tempDir("claude-tesla-");
    const targetConfigDir = tempDir("claude-default-");
    const cwd = tempDir("claude-cwd-");
    const { projectDir, transcript } = await seedSession({
      configDir: sourceConfigDir,
      cwd,
      sessionId: "s1",
    });
    const targetTranscript = path.join(
      targetConfigDir,
      "projects",
      path.basename(projectDir),
      "s1.jsonl",
    );
    const targetSubagent = path.join(
      path.dirname(targetTranscript),
      "s1",
      "subagents",
      "agent-a1.jsonl",
    );
    writeFile(targetTranscript, '{"type":"user","message":"stale"}\n');
    writeFile(targetSubagent, '{"type":"user","message":"stale"}\n');
    writeFileSync(transcript, '{"type":"user","message":"latest"}\n');

    const plan = await planClaudeSessionTransfer({
      sourceConfigDir,
      targetConfigDir,
      sessionId: "s1",
      cwd,
    });
    const applied = await applyClaudeSessionTransfer(plan!);

    expect(readFileSync(targetTranscript, "utf8")).toContain("latest");
    expect(readFileSync(targetSubagent, "utf8")).toContain("Explore");

    await applied.undo();
    expect(existsSync(targetTranscript)).toBe(true);
  });

  it("removes a transcript it copied when the resume is undone", async () => {
    const sourceConfigDir = tempDir("claude-tesla-");
    const targetConfigDir = tempDir("claude-default-");
    const cwd = tempDir("claude-cwd-");
    const { projectDir } = await seedSession({ configDir: sourceConfigDir, cwd, sessionId: "s1" });

    const plan = await planClaudeSessionTransfer({
      sourceConfigDir,
      targetConfigDir,
      sessionId: "s1",
      cwd,
    });
    const applied = await applyClaudeSessionTransfer(plan!);
    await applied.undo();

    const targetTranscript = path.join(
      targetConfigDir,
      "projects",
      path.basename(projectDir),
      "s1.jsonl",
    );
    expect(existsSync(targetTranscript)).toBe(false);
  });
});
