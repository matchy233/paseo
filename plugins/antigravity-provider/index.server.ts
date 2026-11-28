import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createAntigravityProvider } from "./server/provider.js";
import { discover, fetchUsage, inputSchema } from "./server/usage.js";

export default function contribute(server: PluginServerContext) {
  server.registerUsageSource({
    id: "antigravity",
    label: "Antigravity",
    icon: "icon.svg",
    providers: ["antigravity"],
    input: inputSchema,
    discover: (scope) => discover(scope),
    fetch: fetchUsage,
  });
  server.registerProvider(createAntigravityProvider());
  return () => {};
}
