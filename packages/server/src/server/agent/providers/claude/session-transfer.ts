import { randomUUID } from "node:crypto";
import {
  access,
  copyFile,
  cp,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import path from "node:path";
import type { NativeSessionStore } from "../../agent-sdk-types.js";
import { claudeConfigDir, claudeTranscriptPath } from "./project-dir.js";

// Claude Code picks its API from these, in the launch env or in settings.json `env`.
const API_BACKEND_ENV_KEYS = [
  "ANTHROPIC_BASE_URL",
  "CLAUDE_CODE_USE_BEDROCK",
  "ANTHROPIC_BEDROCK_BASE_URL",
  "CLAUDE_CODE_USE_VERTEX",
  "ANTHROPIC_VERTEX_BASE_URL",
  "CLAUDE_CODE_USE_FOUNDRY",
  "ANTHROPIC_FOUNDRY_BASE_URL",
] as const;

const PLAIN_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export type ClaudeSessionTransfer =
  | { kind: "shared" }
  | {
      kind: "copy";
      transcript: CopyPair;
      /** The session's subagent transcripts and tool results, then its file checkpoints. */
      companions: CopyPair[];
    };

interface CopyPair {
  from: string;
  to: string;
}

export interface AppliedClaudeSessionTransfer {
  /** Removes a transcript the transfer created, so a failed resume leaves no importable copy. */
  undo(): Promise<void>;
}

export async function describeClaudeSessionStore(
  env: NodeJS.ProcessEnv,
): Promise<NativeSessionStore> {
  const configDir = claudeConfigDir(env);
  const settingsEnv = await readSettingsEnv(configDir);
  const apiBackend = API_BACKEND_ENV_KEYS.map((key) => {
    const value = (settingsEnv[key] ?? env[key] ?? "").trim().replace(/\/+$/, "");
    return `${key}=${value}`;
  }).join("\n");
  return { harness: "claude", configDir, apiBackend };
}

async function readSettingsEnv(configDir: string): Promise<Record<string, string | undefined>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path.join(configDir, "settings.json"), "utf8"));
  } catch {
    return {};
  }
  const env = isRecord(parsed) ? parsed.env : undefined;
  if (!isRecord(env)) return {};
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

/**
 * Plans moving session `sessionId` from one Claude config dir to another so Claude Code launched
 * on the target resumes it. Null when the source has no transcript for it.
 */
export async function planClaudeSessionTransfer(input: {
  sourceConfigDir: string;
  targetConfigDir: string;
  sessionId: string;
  cwd: string;
}): Promise<ClaudeSessionTransfer | null> {
  if (!PLAIN_SESSION_ID.test(input.sessionId)) return null;
  const transcript = await claudeTranscriptPath({
    cwd: input.cwd,
    sessionId: input.sessionId,
    configDir: input.sourceConfigDir,
  });
  if (!(await isFile(transcript))) return null;
  if ((await canonicalDir(input.sourceConfigDir)) === (await canonicalDir(input.targetConfigDir))) {
    return { kind: "shared" };
  }
  // Claude Code resumes from the project folder the session started in, which can differ from
  // the one the current cwd encodes to; the target keeps the same folder name.
  const sourceProject = path.dirname(transcript);
  const targetProject = path.join(input.targetConfigDir, "projects", path.basename(sourceProject));
  return {
    kind: "copy",
    transcript: { from: transcript, to: path.join(targetProject, `${input.sessionId}.jsonl`) },
    companions: [
      {
        from: path.join(sourceProject, input.sessionId),
        to: path.join(targetProject, input.sessionId),
      },
      {
        from: path.join(input.sourceConfigDir, "file-history", input.sessionId),
        to: path.join(input.targetConfigDir, "file-history", input.sessionId),
      },
    ],
  };
}

/**
 * Run after the source session closed: Claude Code flushes the transcript on exit, and Windows
 * keeps it locked while the process runs. The transcript is written last and replaced in one
 * rename, so the target never resumes a partial file.
 */
export async function applyClaudeSessionTransfer(
  transfer: ClaudeSessionTransfer,
): Promise<AppliedClaudeSessionTransfer> {
  if (transfer.kind === "shared") return { undo: async () => {} };
  for (const companion of transfer.companions) {
    if (await isDirectory(companion.from)) {
      await cp(companion.from, companion.to, { recursive: true, force: true });
    }
  }
  const createdTranscript = !(await exists(transfer.transcript.to));
  await copyFileAtomically(transfer.transcript);
  return {
    undo: async () => {
      if (createdTranscript) await rm(transfer.transcript.to, { force: true });
    },
  };
}

async function copyFileAtomically(pair: CopyPair): Promise<void> {
  const directory = path.dirname(pair.to);
  await mkdir(directory, { recursive: true });
  const temp = path.join(directory, `.${path.basename(pair.to)}.${randomUUID()}.tmp`);
  try {
    await copyFile(pair.from, temp);
    await rename(temp, pair.to);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

async function canonicalDir(dir: string): Promise<string> {
  const resolved = await realpath(dir).catch(() => path.resolve(dir));
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

async function isFile(file: string): Promise<boolean> {
  return (await stat(file).catch(() => null))?.isFile() ?? false;
}

async function isDirectory(dir: string): Promise<boolean> {
  return (await stat(dir).catch(() => null))?.isDirectory() ?? false;
}

async function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
