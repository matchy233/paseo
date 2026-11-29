// FORK(model-switch-divider)
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n as testI18n } from "@/i18n/i18next";
import { ModelSwitchMarker } from "@/components/message";

void testI18n;

beforeEach(() => vi.stubGlobal("React", React));

let root: Root;
let container: HTMLDivElement;
let queryClient: QueryClient;

beforeEach(() => {
  container = document.createElement("div");
  container.style.width = "390px";
  document.body.appendChild(container);
  root = createRoot(container);
  queryClient = new QueryClient();
});

afterEach(() => {
  act(() => root.unmount());
  queryClient.clear();
  container.remove();
});

describe("ModelSwitchMarker", () => {
  it("keeps a long model change on one line inside a phone-width timeline", () => {
    const fromModel = "claude-opus-5-5-extended-context-preview-20261101";
    const toModel = "claude-sonnet-5-5-extended-context-preview-20261101";
    act(() =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <ModelSwitchMarker
            provider="claude"
            fromModel={fromModel}
            toModel={toModel}
            fromThinkingOptionId="medium"
            toThinkingOptionId="high"
          />
        </QueryClientProvider>,
      ),
    );

    const marker = container.querySelector<HTMLElement>('[data-testid="model-switch-marker"]');
    expect(marker?.getAttribute("aria-label")).toBe(
      `Model changed from ${fromModel} · medium to ${toModel} · high`,
    );
    const text = Array.from(marker?.querySelectorAll<HTMLElement>("div") ?? []).find(
      (element) => element.textContent === `${fromModel} · medium → ${toModel} · high`,
    );
    expect(text).toBeDefined();

    const bounds = container.getBoundingClientRect();
    for (const element of [marker!, ...marker!.querySelectorAll<HTMLElement>("*")]) {
      expect(element.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right + 0.5);
    }
    expect(text!.getBoundingClientRect().height).toBeLessThan(24);
  });
});
