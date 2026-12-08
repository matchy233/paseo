import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { EditingTextInputHandle } from "@/components/ui/text-input";
import { ComposerEditor } from "../editor.web";

const openExternalUrlMock = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/utils/open-external-url", () => ({
  openExternalUrl: openExternalUrlMock,
}));

interface MountedEditor {
  root: Root;
  container: HTMLElement;
  el: HTMLElement;
  ref: React.RefObject<EditingTextInputHandle | null>;
}

const mounted: MountedEditor[] = [];
const EMPTY_STYLE = {};
const COMPOSER_DATASET = { composerInput: "true" };
const NOOP = () => {};

function mountEditor(initialValue = ""): MountedEditor {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const ref = React.createRef<EditingTextInputHandle | null>();
  act(() => {
    root.render(
      <ComposerEditor
        ref={ref}
        initialValue={initialValue}
        markdown={true}
        monospace={false}
        editable={true}
        scrollEnabled={true}
        autoFocus={false}
        style={EMPTY_STYLE}
        placeholder=""
        accessibilityLabel="composer"
        dataSet={COMPOSER_DATASET}
        onChangeText={NOOP}
        onSelectionChange={NOOP}
        onKeyPress={undefined}
        onPasteImages={NOOP}
        onPasteError={NOOP}
        onFocus={NOOP}
        onBlur={NOOP}
      />,
    );
  });
  const el = container.querySelector('[role="textbox"]') as HTMLElement;
  const item = { root, container, el, ref };
  mounted.push(item);
  return item;
}

beforeEach(() => {
  openExternalUrlMock.mockClear();
});

afterEach(() => {
  for (const item of mounted.splice(0)) {
    act(() => item.root.unmount());
    item.container.remove();
  }
});

describe("ComposerEditor web rich text behavior", () => {
  it("preserves single and blank lines across repeated copy-paste cycles", () => {
    const original = "line1\nline2\n\nline4\n- item 1\n- item 2";
    const editor = mountEditor(original);
    for (let round = 0; round < 3; round += 1) {
      act(() => editor.ref.current?.setSelection({ start: 0, end: original.length }));
      const copyEvent = new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData: new DataTransfer(),
      });
      editor.el.dispatchEvent(copyEvent);
      const copiedPlain = copyEvent.clipboardData?.getData("text/plain");
      expect(copiedPlain).toBe(original);

      act(() => editor.ref.current?.reset());
      const pasteData = new DataTransfer();
      pasteData.setData("text/plain", copiedPlain!);
      editor.el.dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: pasteData }),
      );
      expect(editor.ref.current?.getText()).toBe(original);
    }
  });

  it("applies **bold**, __bold__, *italic*, and _italic_ rules while leaving identifiers and escapes literal", async () => {
    const editor = mountEditor("");
    editor.el.focus();
    await userEvent.keyboard(
      "中文**加粗**和__下划线粗__以及*星斜体*和 _下划线斜体_ 还有\\**转义**和node_modules ",
    );
    expect(editor.el.querySelectorAll("strong").length).toBe(2);
    expect(editor.el.querySelectorAll("em").length).toBe(2);
    expect(editor.ref.current?.getText()).toBe(
      "中文**加粗**和**下划线粗**以及*星斜体*和 *下划线斜体* 还有\\**转义**和node_modules ",
    );
  });

  it("renders markdown links and bare URLs, reveals markdown link source on focus, and opens only on Ctrl/Cmd+Click", async () => {
    const editor = mountEditor("");
    editor.el.focus();
    await userEvent.keyboard("看 [[文档](https://example.com/a) 和 https://paseo.sh/docs");

    const anchors = Array.from(editor.el.querySelectorAll("a"));
    expect(anchors.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["文档", "https://example.com/a"],
      ["https://paseo.sh/docs", "https://paseo.sh/docs"],
    ]);

    await userEvent.keyboard("/v2 ");
    expect(Array.from(editor.el.querySelectorAll("a"))[1]?.getAttribute("href")).toBe(
      "https://paseo.sh/docs/v2",
    );
    expect(editor.ref.current?.getText()).toBe(
      "看 [文档](https://example.com/a) 和 https://paseo.sh/docs/v2 ",
    );

    act(() => editor.ref.current?.setSelection({ start: 3, end: 3 }));
    expect(editor.el.querySelector(".composer-markdown-source")?.textContent).toBe(
      "[文档](https://example.com/a)",
    );

    act(() => editor.ref.current?.setSelection({ start: 0, end: 0 }));
    expect(editor.el.querySelector(".composer-markdown-source")).toBeNull();

    const finalAnchors = Array.from(editor.el.querySelectorAll("a"));
    finalAnchors[0]!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(openExternalUrlMock).not.toHaveBeenCalled();

    finalAnchors[0]!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }),
    );
    expect(openExternalUrlMock).toHaveBeenCalledWith("https://example.com/a");

    finalAnchors[1]!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, metaKey: true }),
    );
    expect(openExternalUrlMock).toHaveBeenCalledWith("https://paseo.sh/docs/v2");
  });

  it("types after a pasted link, not into its label, once the paste is undone and redone", async () => {
    const editor = mountEditor("");
    editor.el.focus();
    await userEvent.keyboard("Investigate: replace this. Thanks");
    act(() => editor.ref.current?.setSelection({ start: 13, end: 25 }));
    const pasteData = new DataTransfer();
    pasteData.setData("text/html", '<a href="https://example.com/issues/1">this FR</a>');
    pasteData.setData("text/plain", "this FR");
    editor.el.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: pasteData }),
    );
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(editor.ref.current?.getText()).toBe("Investigate: replace this. Thanks");
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");

    await userEvent.keyboard(" next");

    expect(editor.ref.current?.getText()).toBe(
      "Investigate: [this FR](https://example.com/issues/1) next. Thanks",
    );
  });
});
