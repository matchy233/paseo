import { posix } from "node:path";

export interface SshConfigFiles {
  homeDirectory: string;
  /** Returns null when the file is missing or unreadable. */
  readFile(path: string): string | null;
  /** File names directly inside `path`; empty when the directory is missing. */
  listDirectory(path: string): string[];
}

const PATTERN_CHARACTERS = /[*?!]/u;

function splitDirective(line: string): { keyword: string; args: string[] } | null {
  const match = /^\s*(\w+)\s*(?:=\s*|\s+)(.*)$/u.exec(line);
  if (!match) return null;
  const args = match[2]!.trim().split(/\s+/u).filter(Boolean);
  return { keyword: match[1]!.toLowerCase(), args };
}

function resolveIncludePaths(pattern: string, files: SshConfigFiles): string[] {
  const sshDirectory = `${files.homeDirectory}/.ssh`;
  const expanded = pattern.startsWith("~/")
    ? `${files.homeDirectory}/${pattern.slice(2)}`
    : pattern;
  const absolute =
    posix.isAbsolute(expanded) || /^[A-Za-z]:\//u.test(expanded)
      ? expanded
      : `${sshDirectory}/${expanded}`;
  const directory = posix.dirname(absolute);
  const name = posix.basename(absolute);
  if (!PATTERN_CHARACTERS.test(name)) return [absolute];
  const source = name
    .replace(/[.+^$()|[\]\\{}]/gu, "\\$&")
    .replace(/\*/gu, ".*")
    .replace(/\?/gu, ".");
  const matcher = new RegExp("^" + source + "$", "u");
  return files
    .listDirectory(directory)
    .filter((entry) => matcher.test(entry))
    .sort()
    .map((entry) => `${directory}/${entry}`);
}

function collectAliases(
  path: string,
  files: SshConfigFiles,
  visited: Set<string>,
  aliases: Set<string>,
): void {
  if (visited.has(path)) return;
  visited.add(path);
  const content = files.readFile(path);
  if (content === null) return;
  for (const line of content.split(/\r?\n/u)) {
    const directive = splitDirective(line.replace(/#.*$/u, ""));
    if (!directive) continue;
    if (directive.keyword === "include") {
      for (const pattern of directive.args) {
        for (const included of resolveIncludePaths(pattern, files)) {
          collectAliases(included, files, visited, aliases);
        }
      }
    } else if (directive.keyword === "host") {
      for (const alias of directive.args) {
        if (!PATTERN_CHARACTERS.test(alias)) aliases.add(alias);
      }
    }
  }
}

/** Concrete `Host` names from `~/.ssh/config` and its includes, sorted; wildcard patterns are left out. */
export function discoverSshConfigAliases(files: SshConfigFiles): string[] {
  const aliases = new Set<string>();
  collectAliases(`${files.homeDirectory}/.ssh/config`, files, new Set(), aliases);
  return [...aliases].sort();
}
