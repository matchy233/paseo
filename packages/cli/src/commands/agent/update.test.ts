import { describe, expect, it } from "vitest";
import type { AgentProviderNotice } from "@getpaseo/protocol/agent-types";
import {
  applyAgentChanges,
  toAgentUpdateResult,
  type AgentMetadataChanges,
  type AgentUpdateClient,
} from "./update.js";

interface HostFeatures {
  agentThinkingUpdate?: boolean;
  providerSwitching?: boolean;
  promptlessProviderSwitch?: boolean;
}

const CURRENT_HOST: HostFeatures = {
  agentThinkingUpdate: true,
  providerSwitching: true,
  promptlessProviderSwitch: true,
};

class RecordingAgentUpdateClient implements AgentUpdateClient {
  readonly calls: Array<{ method: string; agentId: string; value: unknown }> = [];
  thinkingNotice: AgentProviderNotice | null = null;
  modeNotice: AgentProviderNotice | null = null;

  constructor(private readonly features: HostFeatures = CURRENT_HOST) {}

  getLastServerInfoMessage() {
    return { features: this.features };
  }

  async updateAgent(agentId: string, updates: AgentMetadataChanges): Promise<void> {
    this.calls.push({ method: "updateAgent", agentId, value: updates });
  }

  async setAgentMode(agentId: string, modeId: string): Promise<AgentProviderNotice | null> {
    this.calls.push({ method: "setAgentMode", agentId, value: modeId });
    return this.modeNotice;
  }

  async setAgentModel(agentId: string, modelId: string): Promise<void> {
    this.calls.push({ method: "setAgentModel", agentId, value: modelId });
  }

  async setAgentThinkingOption(
    agentId: string,
    thinkingOptionId: string,
  ): Promise<AgentProviderNotice | null> {
    this.calls.push({ method: "setAgentThinkingOption", agentId, value: thinkingOptionId });
    return this.thinkingNotice;
  }

  async switchAgentProvider(agentId: string, options: unknown): Promise<unknown> {
    this.calls.push({ method: "switchAgentProvider", agentId, value: options });
    return {};
  }
}

const CLAUDE_AGENT = { id: "agent-1", provider: "claude" };

describe("applyAgentChanges", () => {
  it("updates an agent's thinking without issuing an empty metadata update", async () => {
    const client = new RecordingAgentUpdateClient();

    const result = await applyAgentChanges(client, CLAUDE_AGENT, {
      type: "settings",
      settings: { thinkingOptionId: "high" },
    });

    expect(client.calls).toEqual([
      { method: "setAgentThinkingOption", agentId: "agent-1", value: "high" },
    ]);
    expect(result).toEqual({ notice: null });
  });

  it("requires a daemon that advertises thinking updates", async () => {
    const client = new RecordingAgentUpdateClient({ agentThinkingUpdate: false });

    await expect(
      applyAgentChanges(client, CLAUDE_AGENT, {
        type: "settings",
        settings: { thinkingOptionId: "high" },
      }),
    ).rejects.toMatchObject({
      code: "DAEMON_UPDATE_REQUIRED",
      message: "Update the host to use agent thinking updates.",
    });
    expect(client.calls).toEqual([]);
  });

  it("returns the provider notice from a thinking update", async () => {
    const client = new RecordingAgentUpdateClient();
    client.thinkingNotice = {
      type: "warning",
      message: "Thinking changes apply to the next turn.",
    };

    const notice = await applyAgentChanges(client, CLAUDE_AGENT, {
      type: "settings",
      settings: { thinkingOptionId: "high" },
    });

    expect(notice).toEqual({
      notice: {
        type: "warning",
        message: "Thinking changes apply to the next turn.",
      },
    });
  });

  it("switches to a different provider in place with the target settings", async () => {
    const client = new RecordingAgentUpdateClient();

    const result = await applyAgentChanges(client, CLAUDE_AGENT, {
      type: "settings",
      settings: {
        provider: "codex",
        model: "gpt-5.4",
        modeId: "full-access",
        thinkingOptionId: "high",
      },
    });

    expect(client.calls).toEqual([
      {
        method: "switchAgentProvider",
        agentId: "agent-1",
        value: {
          provider: "codex",
          model: "gpt-5.4",
          modeId: "full-access",
          thinkingOptionId: "high",
        },
      },
    ]);
    expect(result).toEqual({ notice: null });
  });

  it("requires a daemon that can switch providers without a prompt", async () => {
    const client = new RecordingAgentUpdateClient({
      agentThinkingUpdate: true,
      providerSwitching: true,
    });

    await expect(
      applyAgentChanges(client, CLAUDE_AGENT, {
        type: "settings",
        settings: { provider: "codex" },
      }),
    ).rejects.toMatchObject({
      code: "DAEMON_UPDATE_REQUIRED",
      message: "Update the host to switch an agent's provider.",
    });
    expect(client.calls).toEqual([]);
  });

  it("applies model, mode and thinking in place when the provider is unchanged", async () => {
    const client = new RecordingAgentUpdateClient({});
    client.modeNotice = { type: "info", message: "Mode applies to the next turn." };

    const result = await applyAgentChanges(client, CLAUDE_AGENT, {
      type: "settings",
      settings: { provider: "claude", model: "sonnet", modeId: "plan" },
    });

    expect(client.calls).toEqual([
      { method: "setAgentMode", agentId: "agent-1", value: "plan" },
      { method: "setAgentModel", agentId: "agent-1", value: "sonnet" },
    ]);
    expect(result).toEqual({
      notice: { type: "info", message: "Mode applies to the next turn." },
    });
  });

  it("updates metadata", async () => {
    const client = new RecordingAgentUpdateClient();

    await applyAgentChanges(client, CLAUDE_AGENT, {
      type: "metadata",
      updates: { name: "Renamed" },
    });

    expect(client.calls).toEqual([
      { method: "updateAgent", agentId: "agent-1", value: { name: "Renamed" } },
    ]);
  });
});

describe("toAgentUpdateResult", () => {
  it("reports the agent's provider, model, mode and thinking", () => {
    const result = toAgentUpdateResult(
      {
        id: "agent-1",
        title: "Renamed agent",
        labels: { team: "platform" },
        provider: "codex",
        model: "gpt-5.4",
        currentModeId: "full-access",
        effectiveThinkingOptionId: "high",
      },
      { notice: null },
    );

    expect(result).toEqual({
      agentId: "agent-1",
      name: "Renamed agent",
      labels: "team=platform",
      provider: "codex",
      model: "gpt-5.4",
      modeId: "full-access",
      thinkingOptionId: "high",
      noticeType: null,
      notice: null,
    });
  });
});
