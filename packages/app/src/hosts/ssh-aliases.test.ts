import { describe, expect, it } from "vitest";
import { suggestSshAliases } from "./ssh-aliases";

const aliases = [
  "dev-box",
  "hermes",
  "matchy-desktop-wsl-ubuntu-26.04",
  "matchy-mechrevo",
  "work-dev",
];

describe("suggestSshAliases", () => {
  it("lists every alias for an empty query", () => {
    expect(suggestSshAliases(aliases, "")).toEqual(aliases);
  });

  it("puts prefix matches before substring matches", () => {
    expect(suggestSshAliases(aliases, "dev")).toEqual(["dev-box", "work-dev"]);
  });

  it("reads the host out of an ssh:// URI or user@host as you type it", () => {
    expect(suggestSshAliases(aliases, "ssh://matchy-m")).toEqual(["matchy-mechrevo"]);
    expect(suggestSshAliases(aliases, "me@herm")).toEqual(["hermes"]);
  });

  it("drops the suggestion once the query is exactly that alias", () => {
    expect(suggestSshAliases(aliases, "ssh://hermes")).toEqual([]);
  });
});
