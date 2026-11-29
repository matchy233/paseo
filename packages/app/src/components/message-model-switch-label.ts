// FORK(model-switch-divider)
import { i18n } from "@/i18n/i18next";
import type { AgentModelDefinition } from "@getpaseo/protocol/agent-types";

type ModelCatalogEntry = Pick<AgentModelDefinition, "id" | "aliases" | "label" | "thinkingOptions">;

export interface ModelSwitchLabelInput {
  fromModel?: string | null;
  toModel?: string | null;
  fromThinkingOptionId?: string | null;
  toThinkingOptionId?: string | null;
  models: readonly ModelCatalogEntry[] | undefined;
}

export interface ModelSwitchLabel {
  title: string;
  accessibilityLabel: string;
}

export function getModelSwitchLabel(input: ModelSwitchLabelInput): ModelSwitchLabel {
  const from = describeSelection(input.fromModel, input.fromThinkingOptionId, input.models);
  const to = describeSelection(input.toModel, input.toThinkingOptionId, input.models);
  const toShort = input.fromModel === input.toModel && to.thinking ? to.thinking : to.full;
  return {
    title: i18n.t("message.modelSwitch.transition", { from: from.full, to: toShort }),
    accessibilityLabel: i18n.t("message.modelSwitch.accessibilityLabel", {
      from: from.full,
      to: to.full,
    }),
  };
}

function describeSelection(
  modelId: string | null | undefined,
  thinkingOptionId: string | null | undefined,
  models: readonly ModelCatalogEntry[] | undefined,
): { full: string; thinking: string | null } {
  const model = findModel(modelId, models);
  const modelLabel = modelId
    ? (model?.label ?? modelId)
    : i18n.t("message.modelSwitch.defaultModel");
  const thinking = thinkingLabel(model, thinkingOptionId);
  return { full: thinking ? `${modelLabel} · ${thinking}` : modelLabel, thinking };
}

function findModel(
  modelId: string | null | undefined,
  models: readonly ModelCatalogEntry[] | undefined,
): ModelCatalogEntry | undefined {
  if (!modelId) return undefined;
  return models?.find((entry) => entry.id === modelId || entry.aliases?.includes(modelId));
}

function thinkingLabel(
  model: ModelCatalogEntry | undefined,
  thinkingOptionId: string | null | undefined,
): string | null {
  if (!thinkingOptionId) return null;
  return (
    model?.thinkingOptions?.find((option) => option.id === thinkingOptionId)?.label ??
    thinkingOptionId
  );
}
