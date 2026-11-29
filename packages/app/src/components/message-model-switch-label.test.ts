import { describe, expect, it } from "vitest";

import { i18n } from "@/i18n/i18next";
import { getModelSwitchLabel } from "./message-model-switch-label";

const models = [
  {
    id: "claude-opus-5-5",
    aliases: ["opus"],
    label: "Opus 5.5",
    thinkingOptions: [
      { id: "medium", label: "Medium" },
      { id: "high", label: "High" },
    ],
  },
  {
    id: "claude-sonnet-5-5",
    label: "Sonnet 5.5",
    thinkingOptions: [{ id: "medium", label: "Medium" }],
  },
];

describe("getModelSwitchLabel", () => {
  it("names both models and their thinking levels when the model changes", () => {
    expect(
      getModelSwitchLabel({
        fromModel: "opus",
        toModel: "claude-sonnet-5-5",
        fromThinkingOptionId: "medium",
        toThinkingOptionId: "medium",
        models,
      }),
    ).toEqual({
      title: "Opus 5.5 · Medium → Sonnet 5.5 · Medium",
      accessibilityLabel: "Model changed from Opus 5.5 · Medium to Sonnet 5.5 · Medium",
    });
  });

  it("names only the new thinking level when the model stays", () => {
    expect(
      getModelSwitchLabel({
        fromModel: "claude-opus-5-5",
        toModel: "claude-opus-5-5",
        fromThinkingOptionId: "medium",
        toThinkingOptionId: "high",
        models,
      }),
    ).toEqual({
      title: "Opus 5.5 · Medium → High",
      accessibilityLabel: "Model changed from Opus 5.5 · Medium to Opus 5.5 · High",
    });
  });

  it("falls back to raw ids and the default model when the catalog does not know them", () => {
    expect(
      getModelSwitchLabel({
        fromModel: null,
        toModel: "gpt-6.2-sol",
        fromThinkingOptionId: null,
        toThinkingOptionId: "xhigh",
        models: undefined,
      }).title,
    ).toBe("Default model → gpt-6.2-sol · xhigh");
  });

  it("keeps raw ids for models and thinking levels the catalog does not list", () => {
    const catalog = [...models, { id: "claude-haiku-5-5", label: "Haiku 5.5" }];
    expect(
      getModelSwitchLabel({
        fromModel: "mystery-model",
        toModel: "claude-haiku-5-5",
        toThinkingOptionId: "low",
        models: catalog,
      }).title,
    ).toBe("mystery-model → Haiku 5.5 · low");
    expect(
      getModelSwitchLabel({
        fromModel: "claude-opus-5-5",
        toModel: "claude-opus-5-5",
        fromThinkingOptionId: "medium",
        toThinkingOptionId: "max",
        models: catalog,
      }).title,
    ).toBe("Opus 5.5 · Medium → max");
  });

  it("renders in the active app language", async () => {
    await i18n.changeLanguage("zh-CN");
    try {
      expect(
        getModelSwitchLabel({ fromModel: null, toModel: "claude-opus-5-5", models }).title,
      ).toBe("默认模型 → Opus 5.5");
    } finally {
      await i18n.changeLanguage("en");
    }
  });
});
