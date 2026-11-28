import { describe, expect, it, vi } from "vitest"; // FORK(cost-multi-host)
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
// FORK(cost-multi-host)
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { createPluginHosts, type PluginHostsSource } from "./index";

function registry() {
  const hosts = [
    { serverId: "a", label: "Alpha", password: "secret" },
    { serverId: "b", label: "Beta", password: "secret" },
  ];
  const snapshots = new Map<string, NonNullable<ReturnType<PluginHostsSource["getSnapshot"]>>>();
  const listeners = new Set<() => void>();
  const source: PluginHostsSource = {
    getHosts: () => hosts,
    getSnapshot: (id) => snapshots.get(id) ?? null,
    subscribeAll(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeHostList(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const lifetime = new AbortController();
  const runtime = createPluginHosts(source, lifetime.signal);
  return {
    hosts,
    snapshots,
    listeners,
    lifetime,
    runtime,
    source,
    publish() {
      for (const listener of listeners) listener();
    },
  };
}
function ignoreUpdate() {}

function connection(id: string) {
  return new DaemonClient({ url: `ws://${id}`, clientId: "test", reconnect: { enabled: false } });
}

describe("plugin host access", () => {
  it("publishes credential-free configured hosts and only changes snapshots when summaries change", () => {
    const h = registry();
    expect(h.runtime.getSnapshot()).toEqual([
      { serverId: "a", label: "Alpha", status: "offline" },
      { serverId: "b", label: "Beta", status: "offline" },
    ]);
    const before = h.runtime.getSnapshot();
    h.publish();
    expect(h.runtime.getSnapshot()).toBe(before);
    let updates = 0;
    h.runtime.subscribe(() => updates++);
    h.snapshots.set("b", { connectionStatus: "connecting", client: null });
    h.publish();
    expect(updates).toBe(1);
    expect(h.runtime.getSnapshot()[1].status).toBe("connecting");
    h.hosts[1].label = "Renamed";
    h.publish();
    expect(h.runtime.getSnapshot()[1].label).toBe("Renamed");
    h.lifetime.abort();
    expect(h.listeners.size).toBe(0);
  });

  it("rejects unknown and disconnected targets without falling through to another host", () => {
    const h = registry();
    h.snapshots.set("a", { connectionStatus: "online", client: connection("a") });
    expect(() => h.runtime.getPaseoClient("missing")).toThrow("Unknown Paseo host: missing");
    expect(() => h.runtime.getPaseoClient("b")).toThrow("Paseo host is disconnected: b");
    h.lifetime.abort();
  });

  it("isolates installation lifetimes and releases APIs when a connection is replaced", async () => {
    const h = registry();
    const client = connection("b");
    h.snapshots.set("b", { connectionStatus: "online", client });
    h.publish();
    const otherLifetime = new AbortController();
    const other = createPluginHosts(h.source, otherLifetime.signal);
    const api = h.runtime.getPaseoClient("b");
    expect(api).toBe(h.runtime.getPaseoClient("b"));
    expect(api).not.toBe(other.getPaseoClient("b"));
    expect(api).not.toHaveProperty("connect");
    expect(api).not.toHaveProperty("close");
    api.agents.subscribe(ignoreUpdate);
    h.snapshots.set("b", { connectionStatus: "offline", client });
    h.publish();
    expect(() => h.runtime.getPaseoClient("b")).toThrow("disconnected");
    expect(() => api.config.get()).toThrow("Paseo host is disconnected: b");
    h.snapshots.set("b", { connectionStatus: "online", client });
    h.publish();
    expect(h.runtime.getPaseoClient("b")).toBe(api);
    h.snapshots.set("b", { connectionStatus: "online", client: connection("new-b") });
    h.publish();
    expect(() => api.agents.subscribe(ignoreUpdate)).toThrow("disposed");
    expect(() => api.config.get()).toThrow("Paseo client is released: b");
    expect(h.runtime.getPaseoClient("b")).not.toBe(api);
    h.lifetime.abort();
    expect(() => h.runtime.getPaseoClient("b")).toThrow("Plugin has stopped");
    expect(() => other.getPaseoClient("b").agents.subscribe(ignoreUpdate)).not.toThrow();
    otherLifetime.abort();
  });
});

it("reacquires a fresh API after explicit disposal without affecting a later borrower", async () => {
  const h = registry();
  h.snapshots.set("b", { connectionStatus: "online", client: connection("b") });
  const first = h.runtime.getPaseoClient("b");
  await first.dispose();
  const second = h.runtime.getPaseoClient("b");
  expect(second).not.toBe(first);
  expect(() => second.agents.subscribe(ignoreUpdate)).not.toThrow();
  expect(() => first.config.get()).toThrow("Paseo client is released: b");
  await first.dispose();
  expect(h.runtime.getPaseoClient("b")).toBe(second);
  h.lifetime.abort();
  expect(() => second.agents.subscribe(ignoreUpdate)).toThrow("disposed");
});

// FORK(cost-multi-host): exercise the same contract the bundle loader binds to its plugin ID.
describe("host-targeted plugin RPC", () => {
  const contract = defineRpc({
    name: "usage.summary",
    input: z.object({ days: z.number() }),
    output: z.object({ total: z.number() }),
  });
  const input = { days: 7 };

  it("calls the selected connection with the installation ID and parses the RPC response", async () => {
    const h = registry();
    const a = connection("a");
    const b = connection("b");
    const onA = vi.spyOn(a, "invokePluginRpc");
    const onB = vi.spyOn(b, "invokePluginRpc").mockResolvedValue({ total: 10, extra: true });
    h.snapshots.set("a", { connectionStatus: "online", client: a });
    h.snapshots.set("b", { connectionStatus: "online", client: b });

    const rpc = h.runtime.getPluginRpc("cost-usage", "b");
    await expect(rpc(contract, input)).resolves.toEqual({ total: 10 });
    expect(onB).toHaveBeenCalledExactlyOnceWith("cost-usage", "usage.summary", input);
    expect(onA).not.toHaveBeenCalled();
    onB.mockResolvedValue({ total: "10" });
    await expect(rpc(contract, input)).rejects.toBeInstanceOf(z.ZodError);
    h.lifetime.abort();
  });

  it("distinguishes an unknown host, disconnected host, and unavailable target plugin", async () => {
    const h = registry();
    const a = connection("a");
    const b = connection("b");
    const onA = vi.spyOn(a, "invokePluginRpc");
    const unavailable = new Error(
      "Request failed: Plugin is not available: cost-usage requestType=plugin.rpc.invoke.request code=handler_error",
    );
    const onB = vi.spyOn(b, "invokePluginRpc").mockRejectedValue(unavailable);
    h.snapshots.set("a", { connectionStatus: "online", client: a });

    expect(() => h.runtime.getPluginRpc("cost-usage", "missing")).toThrow(
      "Unknown Paseo host: missing",
    );
    expect(() => h.runtime.getPluginRpc("cost-usage", "b")).toThrow(
      "Paseo host is disconnected: b",
    );
    h.snapshots.set("b", { connectionStatus: "online", client: b });
    await expect(h.runtime.getPluginRpc("cost-usage", "b")(contract, input)).rejects.toBe(
      unavailable,
    );
    expect(onB).toHaveBeenCalledTimes(1);
    expect(onA).not.toHaveBeenCalled();
    h.lifetime.abort();
  });

  it("keeps a retained caller on its original connection and checks current host state", async () => {
    const h = registry();
    const b = connection("b");
    const invoke = vi.spyOn(b, "invokePluginRpc");
    h.snapshots.set("b", { connectionStatus: "online", client: b });
    const rpc = h.runtime.getPluginRpc("cost-usage", "b");
    h.snapshots.set("b", { connectionStatus: "offline", client: b });
    await expect(rpc(contract, input)).rejects.toThrow("Paseo host is disconnected: b");
    const replacement = connection("new-b");
    const invokeReplacement = vi.spyOn(replacement, "invokePluginRpc");
    h.snapshots.set("b", { connectionStatus: "online", client: replacement });
    await expect(rpc(contract, input)).rejects.toThrow(
      "Paseo connection changed; call getPluginRpc again: b",
    );
    expect(invoke).not.toHaveBeenCalled();
    expect(invokeReplacement).not.toHaveBeenCalled();
    h.lifetime.abort();
  });

  it("rejects pending and later calls when the installation stops", async () => {
    const h = registry();
    const b = connection("b");
    const response = Promise.withResolvers<unknown>();
    const invoke = vi.spyOn(b, "invokePluginRpc").mockReturnValue(response.promise);
    h.snapshots.set("b", { connectionStatus: "online", client: b });
    const rpc = h.runtime.getPluginRpc("cost-usage", "b");
    const pending = rpc(contract, input);
    h.lifetime.abort();
    await expect(pending).rejects.toThrow("Plugin has stopped");
    await expect(rpc(contract, input)).rejects.toThrow("Plugin has stopped");
    expect(() => h.runtime.getPluginRpc("cost-usage", "b")).toThrow("Plugin has stopped");
    expect(invoke).toHaveBeenCalledTimes(1);
    response.resolve({ total: 10 });
  });
});
