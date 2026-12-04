import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { buildDocJson, flatToMarkdown, markdownToFlat, serializeEditorDoc } from "./doc";
import {
  findBareUrls,
  isAllowedLinkHref,
  matchBareUrl,
  matchMarkdownLink,
  parseInlineMarkdown,
} from "./inline-markdown";
import { createComposerExtensions } from "./extensions";

describe("composer inline markdown links", () => {
  it("parses markdown links and bare http(s) URLs while keeping filenames, images, and code literal", () => {
    expect(
      parseInlineMarkdown(
        "看 [文档](https://example.com/a_(b)) 和 https://paseo.sh/guide?x=1，完成",
      ),
    ).toEqual([
      { text: "看 ", marks: [] },
      { text: "文档", marks: [], link: { href: "https://example.com/a_(b)", autolink: false } },
      { text: " 和 ", marks: [] },
      {
        text: "https://paseo.sh/guide?x=1",
        marks: [],
        link: { href: "https://paseo.sh/guide?x=1", autolink: true },
      },
      { text: "，完成", marks: [] },
    ]);

    expect(
      parseInlineMarkdown(
        "files package.json doc.ts and [x](javascript:alert(1)) and `https://a.com`",
      ),
    ).toEqual([
      { text: "files package.json doc.ts and [x](javascript:alert(1)) and ", marks: [] },
      { text: "https://a.com", marks: ["code"] },
    ]);
  });

  it("preserves nested emphasis inside links, bold around bare URLs, and distinct adjacent links", () => {
    expect(
      parseInlineMarkdown(
        "[**bold** link](https://a.com) **https://b.com/a_b** [a](https://a.com)[b](https://b.com)",
      ),
    ).toEqual([
      { text: "bold", marks: ["bold"], link: { href: "https://a.com", autolink: false } },
      { text: " link", marks: [], link: { href: "https://a.com", autolink: false } },
      { text: " ", marks: [] },
      {
        text: "https://b.com/a_b",
        marks: ["bold"],
        link: { href: "https://b.com/a_b", autolink: true },
      },
      { text: " ", marks: [] },
      { text: "a", marks: [], link: { href: "https://a.com", autolink: false } },
      { text: "b", marks: [], link: { href: "https://b.com", autolink: false } },
    ]);
  });

  it("validates link destinations and boundary characters for bare and angle-bracket URLs", () => {
    expect(isAllowedLinkHref("https://example.com")).toBe(true);
    expect(isAllowedLinkHref("mailto:user@example.com")).toBe(true);
    expect(isAllowedLinkHref("/docs/start")).toBe(true);
    expect(isAllowedLinkHref("javascript:alert(1)")).toBe(false);
    expect(isAllowedLinkHref("not-a-url")).toBe(false);
    expect(isAllowedLinkHref("https://example.com\x01")).toBe(false);
    expect(isAllowedLinkHref("https://example.com\x7f")).toBe(false);
    expect(isAllowedLinkHref("https://example.com\u00a0x")).toBe(false);

    expect(matchBareUrl("ahttps://example.com", 1)).toBeNull();
    expect(matchBareUrl("https://example.com", 0)).toEqual({
      end: 19,
      href: "https://example.com",
    });

    const wrapped = "看(https://a.com/x(1))和[https://b.com/y]!";
    expect(findBareUrls(wrapped)).toEqual([
      { start: 2, end: 20, href: "https://a.com/x(1)" },
      { start: 23, end: 38, href: "https://b.com/y" },
    ]);

    expect(parseInlineMarkdown("x > y [angle](<https://example.com/a(1)>)")).toEqual([
      { text: "x > y ", marks: [] },
      { text: "angle", marks: [], link: { href: "https://example.com/a(1)", autolink: false } },
    ]);
    expect(matchMarkdownLink("x > y [a](<https://a.com)", 6)).toBeNull();
    expect(matchMarkdownLink("[a](<https://a.com>x)", 0)).toBeNull();
    expect(matchMarkdownLink("[a](<javascript:alert(1)>)", 0)).toBeNull();
  });

  it("round-trips links and bare URLs through editor document serialization and offset mapping", () => {
    const samples = [
      "[hi](https://a.com)",
      "[**bold** link](https://a.com/x)",
      "看 [a](https://a.com)[b](https://b.com) 和 https://c.com/foo_bar 完成",
      "**https://b.com/a_b**",
    ];
    for (const sample of samples) {
      const editor = new Editor({
        extensions: createComposerExtensions({ placeholder: () => "" }),
        content: buildDocJson(sample),
      });
      const map = serializeEditorDoc(editor.state.doc);
      expect(map.value).toBe(sample);
      for (let mdOffset = 0; mdOffset <= sample.length; mdOffset += 1) {
        const flat = markdownToFlat(map, mdOffset);
        expect(flat).toBeGreaterThanOrEqual(0);
        expect(flat).toBeLessThanOrEqual(map.docLength);
        expect(flatToMarkdown(map, flat)).toBeGreaterThanOrEqual(0);
      }
      editor.destroy();
    }
  });
});
