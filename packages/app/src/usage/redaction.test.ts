import { describe, expect, it } from "vitest";
import { redactedPlaceholder } from "./redaction";

describe("redactedPlaceholder", () => {
  it("scrambles letters and digits and keeps the separators", () => {
    expect(redactedPlaceholder("me@example.com")).toBe("bm@wgxgqxd.gm8");
    expect(redactedPlaceholder("first.last-x_y@mail.example.org")).toBe(
      "3rh8c.pj3a-q_r@y87g.gmhp8qj.q6d",
    );
  });

  it("depends on letter case", () => {
    expect(redactedPlaceholder("Tesla@Example.com")).toBe("ju32b@857kqu2.jgr");
  });

  it("returns an empty string for an empty value", () => {
    expect(redactedPlaceholder("")).toBe("");
  });
});
