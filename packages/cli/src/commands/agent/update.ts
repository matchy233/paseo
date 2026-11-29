import type { Command } from "commander";
import type { AgentProviderNotice } from "@getpaseo/protocol/agent-types";
import type { AgentSnapshotPayload } from "@getpaseo/protocol/messages";
import { connectToDaemon } from "../../utils/client.js";
import { resolveProviderAndModel } from "../../utils/provider-model.js";
import type {
  CommandOptions,
  SingleResult,
  OutputSchema,
  CommandError,
} from "../../output/index.js";

/** Result type for agent update command */
export interface AgentUpdateResult {
  agentId: string;
  name: string | null;
  labels: string;
  provider: string;
  model: string | null;
  modeId: string | null;
  thinkingOptionId: string | null;
  noticeType: AgentProviderNotice["type"] | null;
  notice: string | null;
}

/** Schema for update command output */
export const updateSchema: OutputSchema<AgentUpdateResult> = {
  idField: "agentId",
  columns: [
    { header: "AGENT ID", field: "agentId" },
    { header: "NAME", field: "name" },
    { header: "LABELS", field: "labels" },
    { header: "PROVIDER", field: "provider" },
    { header: "MODEL", field: "model" },
    { header: "MODE", field: "modeId" },
    { header: "THINKING", field: "thinkingOptionId" },
    { header: "NOTICE", field: "notice" },
  ],
};

export interface AgentUpdateOptions extends CommandOptions {
  name?: string;
  label?: string[];
  provider?: string;
  model?: string;
  mode?: string;
  thinking?: string;
  host?: string;
}

export type AgentUpdateCommandResult = SingleResult<AgentUpdateResult>;

export interface AgentMetadataChanges {
  name?: string;
  labels?: Record<string, string>;
}

export interface AgentSettingsChanges {
  provider?: string;
  model?: string;
  modeId?: string;
  thinkingOptionId?: string;
}

interface AgentUpdateServerInfo {
  features?: {
    agentThinkingUpdate?: boolean;
    providerSwitching?: boolean;
    promptlessProviderSwitch?: boolean;
  };
}

export interface AgentUpdateClient {
  getLastServerInfoMessage(): AgentUpdateServerInfo | null;
  updateAgent(agentId: string, updates: AgentMetadataChanges): Promise<void>;
  setAgentMode(agentId: string, modeId: string): Promise<AgentProviderNotice | null>;
  setAgentModel(agentId: string, modelId: string): Promise<void>;
  setAgentThinkingOption(
    agentId: string,
    thinkingOptionId: string,
  ): Promise<AgentProviderNotice | null>;
  switchAgentProvider(
    agentId: string,
    options: { provider: string; model?: string; modeId?: string; thinkingOptionId?: string },
  ): Promise<unknown>;
}

export type AgentChanges =
  | { type: "metadata"; updates: AgentMetadataChanges }
  | { type: "settings"; settings: AgentSettingsChanges };

export interface AppliedAgentChanges {
  notice: AgentProviderNotice | null;
}

export function toAgentUpdateResult(
  agent: Pick<
    AgentSnapshotPayload,
    "id" | "title" | "labels" | "provider" | "model" | "currentModeId" | "effectiveThinkingOptionId"
  >,
  appliedChanges: AppliedAgentChanges,
): AgentUpdateResult {
  return {
    agentId: agent.id,
    name: agent.title,
    labels: formatLabels(agent.labels),
    provider: agent.provider,
    model: agent.model,
    modeId: agent.currentModeId,
    thinkingOptionId: agent.effectiveThinkingOptionId ?? null,
    noticeType: appliedChanges.notice?.type ?? null,
    notice: appliedChanges.notice?.message ?? null,
  };
}

export async function applyAgentChanges(
  client: AgentUpdateClient,
  agent: Pick<AgentSnapshotPayload, "id" | "provider">,
  changes: AgentChanges,
): Promise<AppliedAgentChanges> {
  if (changes.type === "metadata") {
    await client.updateAgent(agent.id, changes.updates);
    return { notice: null };
  }
  const { provider, ...target } = changes.settings;
  if (provider !== undefined && provider !== agent.provider) {
    await switchProvider(client, agent.id, { provider, ...target });
    return { notice: null };
  }
  return applySettingsInPlace(client, agent.id, target);
}

function requireHostFeature(supported: boolean, message: string): void {
  if (!supported) {
    throw { code: "DAEMON_UPDATE_REQUIRED", message } satisfies CommandError;
  }
}

async function switchProvider(
  client: AgentUpdateClient,
  agentId: string,
  target: AgentSettingsChanges & { provider: string },
): Promise<void> {
  const features = client.getLastServerInfoMessage()?.features;
  // COMPAT(promptlessProviderSwitch): added in v0.18.1, remove gate after 2027-05-29.
  requireHostFeature(
    features?.providerSwitching === true && features.promptlessProviderSwitch === true,
    "Update the host to switch an agent's provider.",
  );
  await client.switchAgentProvider(agentId, {
    provider: target.provider,
    ...(target.model !== undefined ? { model: target.model } : {}),
    ...(target.modeId !== undefined ? { modeId: target.modeId } : {}),
    ...(target.thinkingOptionId !== undefined ? { thinkingOptionId: target.thinkingOptionId } : {}),
  });
}

async function applySettingsInPlace(
  client: AgentUpdateClient,
  agentId: string,
  settings: Omit<AgentSettingsChanges, "provider">,
): Promise<AppliedAgentChanges> {
  if (settings.thinkingOptionId !== undefined) {
    // COMPAT(agentThinkingUpdate): added in v0.2.4, remove gate after 2027-01-28.
    requireHostFeature(
      client.getLastServerInfoMessage()?.features?.agentThinkingUpdate === true,
      "Update the host to use agent thinking updates.",
    );
  }
  let notice: AgentProviderNotice | null = null;
  if (settings.modeId !== undefined) {
    notice = (await client.setAgentMode(agentId, settings.modeId)) ?? notice;
  }
  if (settings.model !== undefined) {
    await client.setAgentModel(agentId, settings.model);
  }
  if (settings.thinkingOptionId !== undefined) {
    notice = (await client.setAgentThinkingOption(agentId, settings.thinkingOptionId)) ?? notice;
  }
  return { notice };
}

function parseLabelOptions(labels: string[] | undefined): Record<string, string> {
  const parsed: Record<string, string> = {};
  if (!labels) {
    return parsed;
  }

  for (const rawLabel of labels) {
    for (const segment of rawLabel.split(",")) {
      const label = segment.trim();
      if (!label) {
        continue;
      }

      const eqIndex = label.indexOf("=");
      if (eqIndex === -1) {
        const error: CommandError = {
          code: "INVALID_LABEL",
          message: `Invalid label format: ${label}`,
          details: "Labels must be in key=value format",
        };
        throw error;
      }

      const key = label.slice(0, eqIndex).trim();
      const value = label.slice(eqIndex + 1);
      if (!key) {
        const error: CommandError = {
          code: "INVALID_LABEL",
          message: `Invalid label format: ${label}`,
          details: "Labels must include a non-empty key in key=value format",
        };
        throw error;
      }

      parsed[key] = value;
    }
  }

  return parsed;
}

function formatLabels(labels: Record<string, string>): string {
  const entries = Object.entries(labels);
  if (entries.length === 0) {
    return "-";
  }
  return entries.map(([key, value]) => `${key}=${value}`).join(",");
}

function requireNonEmpty(
  value: string | undefined,
  flag: string,
  details: string,
): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) {
    throw {
      code: "INVALID_OPTIONS",
      message: `${flag} cannot be empty`,
      details,
    } satisfies CommandError;
  }
  return trimmed;
}

function parseSettingsChanges(options: AgentUpdateOptions): AgentSettingsChanges {
  const thinkingOptionId = options.thinking?.trim();
  if (options.thinking !== undefined && !thinkingOptionId) {
    throw {
      code: "INVALID_THINKING_OPTION",
      message: "--thinking cannot be empty",
      details:
        'Provide a thinking option ID. Use "paseo provider models <provider> --thinking" to list valid IDs.',
    } satisfies CommandError;
  }
  const modeId = requireNonEmpty(
    options.mode,
    "--mode",
    'Provide a mode ID. Use "paseo provider ls" to list each provider\'s modes.',
  );
  const resolved =
    options.provider !== undefined
      ? resolveProviderAndModel({ provider: options.provider, model: options.model })
      : {
          provider: undefined,
          model: requireNonEmpty(options.model, "--model", "Provide a model ID."),
        };
  return {
    ...(resolved.provider !== undefined ? { provider: resolved.provider } : {}),
    ...(resolved.model !== undefined ? { model: resolved.model } : {}),
    ...(modeId !== undefined ? { modeId } : {}),
    ...(thinkingOptionId ? { thinkingOptionId } : {}),
  };
}

function parseMetadataChanges(options: AgentUpdateOptions): AgentMetadataChanges {
  const name = options.name?.trim();
  if (options.name !== undefined && !name) {
    throw {
      code: "INVALID_NAME",
      message: "Name cannot be empty",
      details: "Use --name <name> with a non-empty value",
    } satisfies CommandError;
  }
  const labels = parseLabelOptions(options.label);
  return {
    ...(name ? { name } : {}),
    ...(Object.keys(labels).length > 0 ? { labels } : {}),
  };
}

function parseAgentChanges(options: AgentUpdateOptions): AgentChanges {
  const updates = parseMetadataChanges(options);
  const settings = parseSettingsChanges(options);

  const hasMetadataUpdates = Object.keys(updates).length > 0;
  const hasSettingsUpdates = Object.keys(settings).length > 0;
  if (hasMetadataUpdates && hasSettingsUpdates) {
    throw {
      code: "INVALID_OPTIONS",
      message:
        "--provider, --model, --mode and --thinking cannot be combined with --name or --label",
      details: "Run separate agent update commands for runtime settings and metadata.",
    } satisfies CommandError;
  }
  if (hasSettingsUpdates) {
    return { type: "settings", settings };
  }
  if (!hasMetadataUpdates) {
    throw {
      code: "NO_CHANGES_PROVIDED",
      message: "Nothing to update",
      details:
        "Provide at least one of: --name <name>, --label <key=value>, --provider <provider>, --model <model>, --mode <mode>, --thinking <id>",
    } satisfies CommandError;
  }
  return { type: "metadata", updates };
}

export async function runUpdateCommand(
  agentIdArg: string,
  options: AgentUpdateOptions,
  _command: Command,
): Promise<AgentUpdateCommandResult> {
  // Validate arguments
  if (!agentIdArg || agentIdArg.trim().length === 0) {
    const error: CommandError = {
      code: "MISSING_AGENT_ID",
      message: "Agent ID is required",
      details: "Usage: paseo agent update <id> [--name <name>] [--label <key=value>]",
    };
    throw error;
  }

  const changes = parseAgentChanges(options);

  const client = await connectToDaemon({ target: options.daemonTarget });

  try {
    const fetchResult = await client.fetchAgent({ agentId: agentIdArg });
    if (!fetchResult) {
      const error: CommandError = {
        code: "AGENT_NOT_FOUND",
        message: `Agent not found: ${agentIdArg}`,
        details: 'Use "paseo ls" to list available agents',
      };
      throw error;
    }
    const agentId = fetchResult.agent.id;

    const appliedChanges = await applyAgentChanges(client, fetchResult.agent, changes);

    const updatedResult = await client.fetchAgent({ agentId });
    if (!updatedResult) {
      throw new Error(`Agent not found after update: ${agentId}`);
    }

    await client.close();

    return {
      type: "single",
      data: toAgentUpdateResult(updatedResult.agent, appliedChanges),
      schema: updateSchema,
    };
  } catch (err) {
    await client.close().catch(() => {});

    // Re-throw CommandError as-is
    if (err && typeof err === "object" && "code" in err) {
      throw err;
    }

    const message = err instanceof Error ? err.message : String(err);
    const error: CommandError = {
      code: "UPDATE_FAILED",
      message: `Failed to update agent: ${message}`,
    };
    throw error;
  }
}
