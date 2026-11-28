import { useFetchQuery } from "@/data/query";
import { getDesktopHost } from "@/desktop/host";

function hostPartOf(query: string): string {
  const withoutScheme = query.trim().replace(/^ssh:\/\//iu, "");
  const withoutUser = withoutScheme.slice(withoutScheme.lastIndexOf("@") + 1);
  return withoutUser.replace(/[/?].*$/u, "").toLowerCase();
}

/** Aliases matching what you typed so far: prefix matches first, then substring matches. */
export function suggestSshAliases(aliases: readonly string[], query: string): string[] {
  const needle = hostPartOf(query);
  if (!needle) return [...aliases];
  const prefix: string[] = [];
  const substring: string[] = [];
  for (const alias of aliases) {
    const candidate = alias.toLowerCase();
    if (candidate === needle) return [];
    if (candidate.startsWith(needle)) prefix.push(alias);
    else if (candidate.includes(needle)) substring.push(alias);
  }
  return [...prefix, ...substring];
}

/** Host aliases from `~/.ssh/config` on this computer; empty outside the desktop app. */
export function useSshConfigAliases(): string[] {
  const discoverHosts = getDesktopHost()?.ssh?.discoverHosts;
  const query = useFetchQuery({
    queryKey: ["ssh-config-aliases"],
    dataShape: "list",
    enabled: Boolean(discoverHosts),
    staleTimeMs: 30_000,
    retry: false,
    queryFn: () => (discoverHosts ? discoverHosts() : Promise.resolve([])),
  });
  return query.data ?? [];
}
