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

import { AppHeader, headerContext } from "./AppHeader";
import { registerComposerToggle, reportComposerOpen } from "../ai/bubbleStore";

let container: HTMLDivElement;
let root: Root;

function props(overrides: Partial<ComponentProps<typeof AppHeader>> = {}): ComponentProps<typeof AppHeader> {
  return {
    onOpenSearch: vi.fn(), onOpenAi: vi.fn(), onToggleSidebar: vi.fn(),
    aiEnabled: true, activeKind: "term", sidebarOpen: true, context: "Local workspace", ...overrides,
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

it("wires the sidebar toggle, search and AI actions without treating buttons as drag regions", async () => {
  const handlers = props();
  await act(async () => root.render(createElement(AppHeader, handlers)));
  const sidebar = container.querySelector<HTMLButtonElement>('[aria-label="Hide sidebar"]')!;
  const search = container.querySelector<HTMLButtonElement>(".husk-header-search")!;
  const ai = container.querySelector<HTMLButtonElement>('[aria-label="Ask Glyph"]')!;
  expect(sidebar.getAttribute("aria-expanded")).toBe("true");
  expect(search.textContent).toContain("Jump to…");
  expect(search.textContent).toContain("⌘K");
  for (const button of [sidebar, search, ai]) expect(button.hasAttribute("data-tauri-drag-region")).toBe(false);
  await act(async () => { sidebar.click(); search.click(); ai.click(); });
  expect(handlers.onToggleSidebar).toHaveBeenCalledOnce();
  expect(handlers.onOpenSearch).toHaveBeenCalledOnce();
  expect(handlers.onOpenAi).toHaveBeenCalledOnce();
  // Settings moved to the foot of the rail (CORE); the title bar has none.
  expect(container.querySelector('[aria-label="Settings"]')).toBeNull();
  await act(async () => root.render(createElement(AppHeader, props({ sidebarOpen: false }))));
  expect(container.querySelector('[aria-label="Show sidebar"]')!.getAttribute("aria-expanded")).toBe("false");
});

it("shows a workspace / context breadcrumb", async () => {
  await act(async () => root.render(createElement(AppHeader, props({ context: "router.ts" }))));
  const crumb = container.querySelector('nav[aria-label="Location"]')!;
  expect(crumb.textContent).toBe("precision-workspace/router.ts");
  expect(crumb.querySelector('[aria-current="location"]')!.textContent).toBe("router.ts");
  expect(headerContext("term", null, null)).toBe("Local workspace");
  expect(headerContext("term", null, "prod-1")).toBe("prod-1");
  expect(headerContext("file", "/w/src/router.ts", null)).toBe("router.ts");
  expect(headerContext("ai", null, null)).toBe("Ask Glyph");
  expect(headerContext("settings", null, null)).toBe("Settings");
  expect(headerContext("pull-requests", null, null)).toBe("Pull requests");
});

it("pairs Ask Glyph beside the terminal through the real composer toggle and mirrors its state", async () => {
  const toggle = vi.fn();
  const stop = registerComposerToggle(toggle);
  await act(async () => root.render(createElement(AppHeader, props())));
  const pair = container.querySelector<HTMLButtonElement>(".husk-header-pair")!;
  expect(pair.textContent).toBe("Side by side");
  expect(pair.getAttribute("aria-pressed")).toBe("false");
  await act(async () => pair.click());
  expect(toggle).toHaveBeenCalledOnce();
  await act(async () => reportComposerOpen(true));
  expect(pair.textContent).toBe("Hide chat");
  expect(pair.getAttribute("aria-pressed")).toBe("true");
  await act(async () => reportComposerOpen(false));
  stop();
});

it("hides Ask Glyph and the pairing control when AI is disabled and marks only the current view", async () => {
  await act(async () => root.render(createElement(AppHeader, props({ aiEnabled: false }))));
  expect(container.querySelector('[aria-label="Ask Glyph"]')).toBeNull();
  expect(container.querySelector(".husk-header-pair")).toBeNull();
  await act(async () => root.render(createElement(AppHeader, props({ activeKind: "ai" }))));
  expect(container.querySelector('[aria-label="Ask Glyph"]')!.getAttribute("aria-pressed")).toBe("true");
  await act(async () => root.render(createElement(AppHeader, props({ activeKind: "term" }))));
  expect(container.querySelector('[aria-label="Ask Glyph"]')!.getAttribute("aria-pressed")).toBe("false");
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
