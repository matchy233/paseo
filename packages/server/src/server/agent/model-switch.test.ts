import { describe, expect, it } from "vitest";
import { modelSwitchSince } from "./model-switch.js";

const previous = { messageId: "msg-1", model: "opus", thinkingOptionId: "medium" };
const segment = new Set(["msg-1"]);

describe("modelSwitchSince", () => {
  it("returns nothing for the first turn", () => {
    expect(
      modelSwitchSince({
        provider: "claude",
        previous: null,
        next: { model: "sonnet", thinkingOptionId: "medium" },
        activeSegmentPromptIds: segment,
      }),
    ).toBeNull();
  });

  it("returns nothing when the previous turn is outside the active segment", () => {
    expect(
      modelSwitchSince({
        provider: "claude",
        previous,
        next: { model: "sonnet", thinkingOptionId: "medium" },
        activeSegmentPromptIds: new Set(["msg-2"]),
      }),
    ).toBeNull();
  });

  it("returns nothing when model and thinking are unchanged", () => {
    expect(
      modelSwitchSince({
        provider: "claude",
        previous,
        next: { model: "opus", thinkingOptionId: "medium" },
        activeSegmentPromptIds: segment,
      }),
    ).toBeNull();
  });

  it("treats an unresolved side as unknown, not as a change", () => {
    expect(
      modelSwitchSince({
        provider: "claude",
        previous: { messageId: "msg-1", model: null, thinkingOptionId: "medium" },
        next: { model: "opus", thinkingOptionId: null },
        activeSegmentPromptIds: segment,
      }),
    ).toBeNull();
  });

  it("describes a model change", () => {
    expect(
      modelSwitchSince({
        provider: "claude",
        previous,
        next: { model: "sonnet", thinkingOptionId: "medium" },
        activeSegmentPromptIds: segment,
      }),
    ).toEqual({
      type: "model_switch",
      provider: "claude",
      fromModel: "opus",
      toModel: "sonnet",
      fromThinkingOptionId: "medium",
      toThinkingOptionId: "medium",
    });
  });

  it("describes a thinking-only change", () => {
    expect(
      modelSwitchSince({
        provider: "codex",
        previous,
        next: { model: "opus", thinkingOptionId: "high" },
        activeSegmentPromptIds: segment,
      }),
    ).toEqual({
      type: "model_switch",
      provider: "codex",
      fromModel: "opus",
      toModel: "opus",
      fromThinkingOptionId: "medium",
      toThinkingOptionId: "high",
    });
  });
});
