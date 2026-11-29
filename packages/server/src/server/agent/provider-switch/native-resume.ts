import type {
  AgentPersistenceHandle,
  AgentTimelineItem,
  AgentProvider,
  NativeSessionStore,
} from "../agent-sdk-types.js";
import {
  applyClaudeSessionTransfer,
  planClaudeSessionTransfer,
  type AppliedClaudeSessionTransfer,
  type ClaudeSessionTransfer,
} from "../providers/claude/session-transfer.js";
import { MAX_HANDOFF_CONTEXT_CHARS, type ProviderSwitchHandoffResult } from "./handoff-context.js";

/** A provider switch that resumes the source's own session on the target provider. */
export interface NativeResumePlan {
  /** The source session, addressed to the target provider. */
  persistence: AgentPersistenceHandle;
  transfer: NativeSessionTransfer;
}

// Each harness that can move a session between its stores adds a variant here.
interface NativeSessionTransfer {
  harness: "claude";
  transfer: ClaudeSessionTransfer;
}

/**
 * Why a switch hands off a chat history summary. `unsupported`, `different_harness` and
 * `different_api_backend` are expected; the rest mean a native resume was possible but the
 * source session could not be found.
 */
export type TextHandoffReason =
  | "unsupported"
  | "different_harness"
  | "different_api_backend"
  | "no_session"
  | "transcript_missing";

export type NativeResumeDecision =
  | { kind: "native_resume"; plan: NativeResumePlan }
  | { kind: "text_handoff"; reason: TextHandoffReason };

export type AppliedNativeSessionTransfer = AppliedClaudeSessionTransfer;

/**
 * What a native resume sends: nothing, since the target session already has the conversation.
 * The budget stays positive because older app replica caches reject a zero budget.
 */
export const NATIVE_RESUME_HANDOFF: ProviderSwitchHandoffResult = {
  attachment: null,
  summary: {
    includedItems: 0,
    truncated: false,
    charCount: 0,
    budgetChars: MAX_HANDOFF_CONTEXT_CHARS,
  },
};

/**
 * Native resume needs both stores to belong to one harness talking to one API backend, and the
 * source session's transcript on disk. Otherwise the switch hands off a chat history summary.
 */
export async function planNativeResume(input: {
  source: NativeSessionStore | undefined;
  target: NativeSessionStore | undefined;
  persistence: AgentPersistenceHandle | null;
  toProvider: AgentProvider;
  cwd: string;
}): Promise<NativeResumeDecision> {
  const { source, target, persistence } = input;
  if (!source || !target) return { kind: "text_handoff", reason: "unsupported" };
  if (source.harness !== target.harness) {
    return { kind: "text_handoff", reason: "different_harness" };
  }
  if (source.apiBackend !== target.apiBackend) {
    return { kind: "text_handoff", reason: "different_api_backend" };
  }
  if (!persistence?.sessionId) return { kind: "text_handoff", reason: "no_session" };
  const transfer = await planClaudeSessionTransfer({
    sourceConfigDir: source.configDir,
    targetConfigDir: target.configDir,
    sessionId: persistence.sessionId,
    cwd: input.cwd,
  });
  if (!transfer) return { kind: "text_handoff", reason: "transcript_missing" };
  return {
    kind: "native_resume",
    plan: {
      persistence: { ...persistence, provider: input.toProvider },
      transfer: { harness: "claude", transfer },
    },
  };
}

/** Whether the item is a provider switch whose target session already holds the conversation. */
export function resumedNatively(item: AgentTimelineItem | undefined): boolean {
  return item?.type === "provider_switch" && item.handoffMode === "native_resume";
}

/** Run only after the source session closed, so its harness flushed and released the files. */
export async function applyNativeSessionTransfer(
  plan: NativeResumePlan,
): Promise<AppliedNativeSessionTransfer> {
  return applyClaudeSessionTransfer(plan.transfer.transfer);
}
