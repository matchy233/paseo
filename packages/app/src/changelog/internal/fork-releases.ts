import type { ChangelogRelease } from "./parse-changelog";

// What's new reads the fork's GitHub releases, whose notes describe the fork changes.
export const FORK_RELEASES_URL =
  "https://api.github.com/repos/matchy233/paseo/releases?per_page=30";
export const FORK_RELEASES_PAGE_URL = "https://github.com/matchy233/paseo/releases";

function toRelease(entry: unknown, includePrereleases: boolean): ChangelogRelease | null {
  if (typeof entry !== "object" || entry === null) return null;
  const {
    tag_name: tag,
    published_at: publishedAt,
    draft,
    prerelease,
    body,
  } = entry as Record<string, unknown>;
  if (typeof tag !== "string" || draft === true) return null;
  if (prerelease === true && !includePrereleases) return null;
  return {
    version: tag.replace(/^v(?=\d)/i, ""),
    date: typeof publishedAt === "string" ? publishedAt.slice(0, 10) : "",
    highlights: typeof body === "string" ? body.trim() : "",
    sections: [],
  };
}

export function parseForkReleases(
  response: unknown,
  { includePrereleases = false }: { includePrereleases?: boolean } = {},
): ChangelogRelease[] {
  if (!Array.isArray(response)) return [];
  return response.flatMap((entry) => toRelease(entry, includePrereleases) ?? []);
}
