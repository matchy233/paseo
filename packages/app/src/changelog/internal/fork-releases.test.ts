import { expect, test } from "vitest";
import { parseForkReleases } from "./fork-releases";

test("turns the fork's published GitHub releases into What's new entries, newest first", () => {
  const releases = parseForkReleases([
    {
      tag_name: "v0.18.1-matchy.2",
      published_at: "2026-11-28T19:29:27Z",
      draft: false,
      body: "- **Host updates:** the sidebar shows when a host is outdated.",
    },
    { tag_name: "v0.18.1-matchy.3", published_at: null, draft: true, body: "unreleased" },
    {
      tag_name: "v0.18.1-matchy.1",
      published_at: "2026-11-28T18:37:54Z",
      draft: false,
      body: null,
    },
  ]);
  expect(releases).toEqual([
    {
      version: "0.18.1-matchy.2",
      date: "2026-11-28",
      highlights: "- **Host updates:** the sidebar shows when a host is outdated.",
      sections: [],
    },
    { version: "0.18.1-matchy.1", date: "2026-11-28", highlights: "", sections: [] },
  ]);
});

test("skips entries that are not releases and rejects a non-list response", () => {
  expect(parseForkReleases([{ draft: false }, "v1", null])).toEqual([]);
  expect(parseForkReleases({ message: "API rate limit exceeded" })).toEqual([]);
});

test("a beta shows only to installs on the Beta channel", () => {
  const response = [
    {
      tag_name: "v0.18.1-matchy.3",
      published_at: "2026-11-29T10:00:00Z",
      prerelease: true,
      body: "beta",
    },
    {
      tag_name: "v0.18.1-matchy.2",
      published_at: "2026-11-28T19:29:27Z",
      prerelease: false,
      body: "stable",
    },
  ];
  expect(parseForkReleases(response).map(({ version }) => version)).toEqual(["0.18.1-matchy.2"]);
  expect(
    parseForkReleases(response, { includePrereleases: true }).map(({ version }) => version),
  ).toEqual(["0.18.1-matchy.3", "0.18.1-matchy.2"]);
});

test("lists releases newest published first, whatever order GitHub returns them in", () => {
  const response = [
    {
      tag_name: "v0.18.1-matchy.3",
      published_at: "2026-11-28T22:31:03Z",
      prerelease: false,
      body: "",
    },
    {
      tag_name: "v0.18.1-matchy.2",
      published_at: "2026-11-28T19:29:27Z",
      prerelease: false,
      body: "",
    },
    {
      tag_name: "v0.18.1-matchy.4",
      published_at: "2026-11-29T00:33:23Z",
      prerelease: true,
      body: "",
    },
  ];
  expect(
    parseForkReleases(response, { includePrereleases: true }).map(({ version }) => version),
  ).toEqual(["0.18.1-matchy.4", "0.18.1-matchy.3", "0.18.1-matchy.2"]);
});
