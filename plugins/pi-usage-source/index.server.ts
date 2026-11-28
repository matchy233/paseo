import type { PluginServerContext } from "@getpaseo/plugin/server";
import { discover, fetchUsage, inputSchema } from "./server/usage.js";

export default function contribute(server: PluginServerContext) {
  server.registerUsageSource({
    id: "pi",
    label: "Pi",
    icon: "icon.svg",
    providers: ["pi"],
    input: inputSchema,
    discover,
    fetch: fetchUsage,
  });
  return () => {};
}
