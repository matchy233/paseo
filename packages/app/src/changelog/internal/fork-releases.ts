import type { ChangelogRelease } from "./parse-changelog";

// What's new reads the fork's GitHub releases, whose notes describe the fork changes.
export const FORK_RELEASES_URL =
  "https://api.github.com/repos/matchy233/paseo/releases?per_page=30";
export const FORK_RELEASES_PAGE_URL = "https://github.com/matchy233/paseo/releases";

interface PublishedRelease {
  release: ChangelogRelease;
  publishedAt: string;
}

function toRelease(entry: unknown, includePrereleases: boolean): PublishedRelease | null {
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
  const published = typeof publishedAt === "string" ? publishedAt : "";
  return {
    release: {
      version: tag.replace(/^v(?=\d)/i, ""),
      date: published.slice(0, 10),
      highlights: typeof body === "string" ? body.trim() : "",
      sections: [],
    },
    publishedAt: published,
  };
}

export function parseForkReleases(
  response: unknown,
  { includePrereleases = false }: { includePrereleases?: boolean } = {},
): ChangelogRelease[] {
  if (!Array.isArray(response)) return [];
  // GitHub lists releases by their target commit's date, so two releases of one commit can come out in any order.
  return response
    .flatMap((entry) => toRelease(entry, includePrereleases) ?? [])
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt))
    .map(({ release }) => release);
}
