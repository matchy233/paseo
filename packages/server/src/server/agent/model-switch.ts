// FORK(model-switch-divider): port of T3's orchestration-v2/modelSwitch.ts `modelSwitchSince`.
import type { AgentProvider, ModelSwitchTimelineItem } from "./agent-sdk-types.js";

export interface ModelSelection {
  model: string | null;
  thinkingOptionId: string | null;
}

/** The selection a turn ran with, anchored to the prompt that started it. */
export interface TurnModelSelection extends ModelSelection {
  messageId: string;
}

/**
 * The divider a new turn brings, measured from the previous turn. Only a previous turn whose
 * prompt is still active in the current provider segment counts, so the first turn of a chat, the
 * first turn after a provider switch (its marker already shows the change) and a rewound turn
 * never produce one. Dropdown changes made between two turns collapse into a single comparison.
 */
export function modelSwitchSince(input: {
  provider: AgentProvider;
  previous: TurnModelSelection | null | undefined;
  next: ModelSelection;
  activeSegmentPromptIds: ReadonlySet<string>;
}): ModelSwitchTimelineItem | null {
  const { previous, next } = input;
  if (!previous || !input.activeSegmentPromptIds.has(previous.messageId)) return null;
  const changed =
    differs(previous.model, next.model) ||
    differs(previous.thinkingOptionId, next.thinkingOptionId);
  if (!changed) return null;
  return {
    type: "model_switch",
    provider: input.provider,
    fromModel: previous.model,
    toModel: next.model,
    fromThinkingOptionId: previous.thinkingOptionId,
    toThinkingOptionId: next.thinkingOptionId,
  };
}

// A null side is unresolved, not a change: a provider default model resolves only once a turn runs.
function differs(from: string | null, to: string | null): boolean {
  return from !== null && to !== null && from !== to;
}
