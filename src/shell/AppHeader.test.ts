// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  workspace: "/Users/dev/precision-workspace",
  mac: true,
  minimize: vi.fn(),
  maximize: vi.fn(),
  unmaximize: vi.fn(),
  close: vi.fn(),
  isMaximized: vi.fn(async () => false),
}));
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => mock.workspace }));
vi.mock("@/lib/platform", () => ({
  get IS_MAC() { return mock.mac; },
  get USE_CUSTOM_WINDOW_CONTROLS() { return !mock.mac; },
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => mock }));

import { AppHeader } from "./AppHeader";

let container: HTMLDivElement;
let root: Root;

function props(overrides: Partial<ComponentProps<typeof AppHeader>> = {}): ComponentProps<typeof AppHeader> {
  return {
    onOpenSearch: vi.fn(), onOpenSettings: vi.fn(), onOpenAi: vi.fn(),
    aiEnabled: true, activeKind: "term", ...overrides,
  };
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mock.workspace = "/Users/dev/precision-workspace";
  mock.mac = true;
  mock.isMaximized.mockResolvedValue(false);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

it("shows the workspace once with the full path in its tooltip, without duplicating tabs", async () => {
  await act(async () => root.render(createElement(AppHeader, props())));
  const identity = container.querySelector<HTMLElement>(".husk-header-workspace")!;
  expect(identity.textContent).toBe("precision-workspace");
  expect(identity.title).toBe(mock.workspace);
  expect(identity.hasAttribute("data-tauri-drag-region")).toBe(true);
  // Direction F artwork, not typeset text; named once for assistive technology.
  const brand = container.querySelector(".husk-header-brand")!;
  expect(brand.textContent).toBe("");
  expect(brand.querySelector('svg[role="img"]')!.getAttribute("aria-label")).toBe("glyph");
  expect(container.querySelector(".husk-header-brand")!.hasAttribute("data-tauri-drag-region")).toBe(true);
  expect(container.querySelector('[role="tablist"]')).toBeNull();
  expect(container.querySelector("header")!.classList.contains("husk-app-header-mac")).toBe(true);
  expect(container.querySelector(".husk-window-controls")).toBeNull();
});

it("accepts Windows paths and provides a neutral identity before a workspace is selected", async () => {
  mock.workspace = "C:\\Users\\dev\\husk\\";
  await act(async () => root.render(createElement(AppHeader, props())));
  expect(container.querySelector(".husk-header-workspace")!.textContent).toBe("husk");
  mock.workspace = "";
  await act(async () => root.render(createElement(AppHeader, props())));
  expect(container.querySelector(".husk-header-workspace")!.textContent).toBe("Glyph");
});

it("wires the labeled search, AI, and Settings actions without treating buttons as drag regions", async () => {
  const handlers = props();
  await act(async () => root.render(createElement(AppHeader, handlers)));
  const search = container.querySelector<HTMLButtonElement>(".husk-header-search")!;
  const ai = container.querySelector<HTMLButtonElement>('[aria-label="Ask Glyph"]')!;
  const settings = container.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!;
  expect(search.textContent).toContain("Jump to…");
  expect(search.textContent).toContain("⌘K");
  for (const button of [search, ai, settings]) expect(button.hasAttribute("data-tauri-drag-region")).toBe(false);
  await act(async () => { search.click(); ai.click(); settings.click(); });
  expect(handlers.onOpenSearch).toHaveBeenCalledOnce();
  expect(handlers.onOpenAi).toHaveBeenCalledOnce();
  expect(handlers.onOpenSettings).toHaveBeenCalledOnce();
});

it("hides Ask Glyph when AI is disabled and marks only the current auxiliary view", async () => {
  await act(async () => root.render(createElement(AppHeader, props({ aiEnabled: false, activeKind: "settings" }))));
  expect(container.querySelector('[aria-label="Ask Glyph"]')).toBeNull();
  expect(container.querySelector('[aria-label="Settings"]')!.getAttribute("aria-pressed")).toBe("true");
  await act(async () => root.render(createElement(AppHeader, props({ activeKind: "ai" }))));
  expect(container.querySelector('[aria-label="Ask Glyph"]')!.getAttribute("aria-pressed")).toBe("true");
  expect(container.querySelector('[aria-label="Settings"]')!.getAttribute("aria-pressed")).toBe("false");
});

it("preserves custom minimize, maximize, restore, and close controls off macOS", async () => {
  mock.mac = false;
  await act(async () => root.render(createElement(AppHeader, props())));
  expect(container.querySelector(".husk-header-search")!.textContent).toContain("Ctrl K");
  expect(container.querySelector("header")!.classList.contains("husk-app-header-mac")).toBe(false);
  const click = async (label: string) => act(async () => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());
  await click("Minimize");
  await click("Maximize");
  mock.isMaximized.mockResolvedValue(true);
  await click("Maximize");
  await click("Close window");
  expect(mock.minimize).toHaveBeenCalledOnce();
  expect(mock.maximize).toHaveBeenCalledOnce();
  expect(mock.unmaximize).toHaveBeenCalledOnce();
  expect(mock.close).toHaveBeenCalledOnce();
});
