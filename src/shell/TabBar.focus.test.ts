// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ mac: true }));
vi.mock("@/lib/platform", () => ({
  get IS_MAC() { return platform.mac; },
  get USE_CUSTOM_WINDOW_CONTROLS() { return !platform.mac; },
}));

import { TabBar } from "./TabBar";
import { CommandCenterContext } from "./menuShortcuts";
import { completeTerminalStatusCommand, disposeTerminalStatus, initializeTerminalStatus, startTerminalStatusCommand } from "../terminal/statusBarState";
import { clearState, markModified, markSaved } from "../editor/dirtyStore";
import { BRAND } from "../brand/brand";

let container: HTMLDivElement;
let root: Root;

function props(overrides: Partial<ComponentProps<typeof TabBar>> = {}): ComponentProps<typeof TabBar> {
  return {
    termTabs: [
      { id: 1, title: "api", root: { kind: "leaf", id: 1 }, focused: 1 },
      { id: 2, title: "relay", root: { kind: "split", id: 9, dir: "row", ratio: 0.5, a: { kind: "leaf", id: 2 }, b: { kind: "leaf", id: 3 } }, focused: 2 },
    ],
    openFiles: [], active: { kind: "term", id: 2 },
    onSelectTerm: vi.fn(), onSelectFile: vi.fn(), onCloseTerm: vi.fn(), onCloseFile: vi.fn(), onNewTerm: vi.fn(),
    onRenameTerm: vi.fn(), onSetTabColor: vi.fn(), onPinTerm: vi.fn(), onUnpinTerm: vi.fn(), onPinFile: vi.fn(), onUnpinFile: vi.fn(),
    onMoveTerm: vi.fn(), onMoveFile: vi.fn(), settingsOpen: false, onSelectSettings: vi.fn(), onCloseSettings: vi.fn(),
    onSelectAi: vi.fn(), onCloseAi: vi.fn(), aiOpen: false, onPinAi: vi.fn(), onUnpinAi: vi.fn(), aiPinned: false,
    paneControls: { panes: 2, outlineOpen: false, onSplit: vi.fn(), onSwitchPane: vi.fn(), onToggleFocus: vi.fn(), onToggleOutline: vi.fn() },
    ...overrides,
  };
}
const bar = () => container.querySelector<HTMLElement>(".husk-tab-bar")!;
const row = () => container.querySelector<HTMLElement>(".glyph-focus-bar");
const capsule = () => container.querySelector<HTMLButtonElement>(".glyph-focus-capsule");
const exit = () => container.querySelector<HTMLButtonElement>('button[aria-label="Exit Focus Mode"]');
const review = () => container.querySelector<HTMLButtonElement>(".glyph-focus-review");
const render = (overrides: Partial<ComponentProps<typeof TabBar>> = {}) => act(async () => root.render(createElement(TabBar, props(overrides))));

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  platform.mac = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it("replaces the strip with one row whose Focus Capsule names the active tab and opens the Tab Navigator", async () => {
  const onShowAllTabs = vi.fn();
  const onExitFocus = vi.fn();
  await render({ focusMode: true, onShowAllTabs, onExitFocus });
  expect(bar().hasAttribute("data-focus-mode")).toBe(true);
  expect(row()!.parentElement).toBe(bar());
  expect(capsule()!.getAttribute("aria-expanded")).toBe("false");
  expect(capsule()!.getAttribute("aria-label")).toBe("relay, 2 panes. Show all tabs");
  expect(container.querySelector(".glyph-focus-title")!.textContent).toBe("relay");
  expect(container.querySelector(".husk-tab-new")).toBeNull();
  expect(container.querySelector('[aria-label="Terminal layout"]')).toBeNull();
  await act(async () => capsule()!.click());
  expect(onShowAllTabs).toHaveBeenCalledOnce();
  const button = exit()!;
  expect(button.closest('[role="group"]')!.getAttribute("aria-label")).toBe("Focus Mode");
  expect(button.getAttribute("aria-keyshortcuts")).toBe("Meta+Shift+Enter");
  expect(button.title).toBe("Exit Focus Mode (⌘⇧↩)");
  await act(async () => button.click());
  expect(onExitFocus).toHaveBeenCalledOnce();
});

it("keeps the strip mounted behind the row, so its tabs and state survive Focus", async () => {
  const onSelectTerm = vi.fn();
  await render({ focusMode: true, onSelectTerm });
  expect([...container.querySelectorAll('[role="tab"]')].map((tab) => tab.getAttribute("aria-label"))).toEqual(["api", "relay, 2 panes"]);
  await act(async () => container.querySelector<HTMLElement>('[role="tab"][aria-label="api"]')!.click());
  expect(onSelectTerm).toHaveBeenCalledWith(1);
});

it("names whatever tab is active, and a lone pane needs no count", async () => {
  await render({ focusMode: true, active: { kind: "term", id: 1 } });
  expect(capsule()!.getAttribute("aria-label")).toBe("api. Show all tabs");
  expect(container.querySelector(".glyph-focus-panes")).toBeNull();
  const file = { path: "/w/src/main.rs", name: "main.rs", content: "", dirty: false } as ComponentProps<typeof TabBar>["openFiles"][number];
  await render({ focusMode: true, openFiles: [file], active: { kind: "file", path: file.path } });
  expect(capsule()!.getAttribute("aria-label")).toBe("main.rs. Show all tabs");
  expect(capsule()!.querySelector(".glyph-focus-icon.explorer-entry-icon")?.getAttribute("data-entry-icon")).toBe("code");
  await render({ focusMode: true, aiOpen: true, active: { kind: "ai" } });
  expect(capsule()!.getAttribute("aria-label")).toBe(`${BRAND.ask}. Show all tabs`);
  await render({ focusMode: true, settingsOpen: true, active: { kind: "settings" } });
  expect(capsule()!.getAttribute("aria-label")).toBe("Settings. Show all tabs");
});

it("marks an active file's unsaved text as its chip does, and only that file's", async () => {
  const files: ComponentProps<typeof TabBar>["openFiles"] = [
    { path: "/w/src/main.rs", name: "main.rs" },
    { path: "/w/src/lib.rs", name: "lib.rs" },
  ];
  try {
    await act(async () => { markSaved("/w/src/main.rs", 1); markModified("/w/src/main.rs", 2); });
    await render({ focusMode: true, openFiles: files, active: { kind: "file", path: "/w/src/main.rs" } });
    expect(capsule()!.getAttribute("aria-label")).toBe("main.rs, unsaved changes. Show all tabs");
    expect(container.querySelector(".glyph-focus-state")!.getAttribute("data-state")).toBe("modified");
    await render({ focusMode: true, openFiles: files, active: { kind: "file", path: "/w/src/lib.rs" } });
    expect(capsule()!.getAttribute("aria-label")).toBe("lib.rs. Show all tabs");
    expect(container.querySelector(".glyph-focus-state")).toBeNull();
  } finally {
    clearState("/w/src/main.rs");
  }
});

it("says when the Tab Navigator is open, and marks a command running in the active tab as its chip does", async () => {
  await render({ focusMode: true, focusNavigatorOpen: true });
  expect(capsule()!.getAttribute("aria-expanded")).toBe("true");
  for (const leaf of [2, 3]) initializeTerminalStatus(leaf, `focus-capsule-${leaf}`);
  try {
    await render({ focusMode: true });
    expect(container.querySelector(".glyph-focus-state")).toBeNull();
    await act(async () => startTerminalStatusCommand(3, "npm test", 1));
    expect(capsule()!.getAttribute("aria-label")).toBe("relay, 2 panes, running. Show all tabs");
    expect(container.querySelector(".glyph-focus-state")!.getAttribute("data-state")).toBe("running");
    // Another tab's command is that tab's business.
    await render({ focusMode: true, active: { kind: "term", id: 1 } });
    expect(container.querySelector(".glyph-focus-state")).toBeNull();
    await render({ focusMode: true });
    await act(async () => completeTerminalStatusCommand(3, 0, 2));
    expect(container.querySelector(".glyph-focus-state")).toBeNull();
  } finally {
    for (const leaf of [2, 3]) disposeTerminalStatus(leaf);
  }
});

it("carries the window's drag region on its empty space only, never on a control", async () => {
  await render({ focusMode: true, focusReviewCount: 1, onFocusReview: vi.fn() });
  for (const element of [bar(), row()!, container.querySelector<HTMLElement>(".glyph-focus-end")!]) {
    expect(element.getAttribute("data-tauri-drag-region")).toBe("");
  }
  expect(bar().hasAttribute("data-focus-mode")).toBe(true);
  for (const element of container.querySelectorAll("[role=tab], button")) expect(element.hasAttribute("data-tauri-drag-region")).toBe(false);
});

it("opens no strip menu from the row, where a right-click belongs to the window", async () => {
  await render({ focusMode: true });
  await act(async () => row()!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 400, clientY: 10 })));
  expect(document.querySelector('[role="menu"]')).toBeNull();
  await render({ focusMode: false });
  await act(async () => bar().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 400, clientY: 10 })));
  expect(document.querySelector('[role="menu"][aria-label="Workspace tabs"]')).not.toBeNull();
});

it("leaves the macOS traffic lights their room, and moves the window controls in elsewhere", async () => {
  await render({ focusMode: true });
  expect(bar().classList.contains("husk-tab-bar-focus-mac")).toBe(true);
  expect(container.querySelector(".husk-window-controls")).toBeNull();
  await act(async () => root.unmount());
  platform.mac = false;
  root = createRoot(container);
  await render({ focusMode: true });
  expect(bar().classList.contains("husk-tab-bar-focus")).toBe(true);
  expect(bar().classList.contains("husk-tab-bar-focus-mac")).toBe(false);
  const controls = container.querySelector(".glyph-focus-end .husk-window-controls")!;
  expect([...controls.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Minimize", "Maximize", "Close window"]);
  expect(exit()!.getAttribute("aria-keyshortcuts")).toBe("Control+Shift+Enter");
});

it("keeps a waiting Ask Glyph review in sight, and opening it is the user's choice", async () => {
  const onFocusReview = vi.fn();
  await render({ focusMode: true, focusReviewCount: 0, onFocusReview });
  expect(review()).toBeNull();
  await render({ focusMode: true, focusReviewCount: 1, onFocusReview });
  expect(review()!.textContent).toBe("1");
  expect(review()!.getAttribute("aria-label")).toBe(`Needs you: 1 pending review. Exit Focus and open ${BRAND.ask}`);
  await render({ focusMode: true, focusReviewCount: 3, onFocusReview });
  expect(review()!.getAttribute("aria-label")).toBe(`Needs you: 3 pending reviews. Exit Focus and open ${BRAND.ask}`);
  expect(onFocusReview).not.toHaveBeenCalled();
  await act(async () => review()!.click());
  expect(onFocusReview).toHaveBeenCalledOnce();
  // Without a handler there is nothing to offer.
  await render({ focusMode: true, focusReviewCount: 3 });
  expect(review()).toBeNull();
});

it("is the ordinary bar outside Focus: no drag region, no Focus row, the new-tab button and the layout actions", async () => {
  await render({ focusMode: false, focusNavigatorOpen: true, focusReviewCount: 2, onFocusReview: vi.fn() });
  for (const element of container.querySelectorAll("[data-tauri-drag-region]")) throw new Error(`drag region on ${element.className}`);
  expect(bar().hasAttribute("data-focus-mode")).toBe(false);
  expect(bar().classList.contains("husk-tab-bar-focus")).toBe(false);
  expect(row()).toBeNull();
  expect(container.querySelector(".husk-tab-new")).not.toBeNull();
  expect(container.querySelector('[aria-label="Terminal layout"]')).not.toBeNull();
  expect(exit()).toBeNull();
  expect(review()).toBeNull();
});

it("gives the Focus bar on macOS the title bar's traffic-light inset in the classic look", () => {
  const inset = (file: string, selector: string) =>
    new RegExp(`^${selector.replace(/[.[\]]/g, "\\$&")}\\s*\\{\\s*padding-left:\\s*(\\d+)px`, "m").exec(readFileSync(resolve(file), "utf8"))?.[1];
  const header = inset("src/shell/AppHeader.css", ".husk-app-header-mac");
  expect(Number(header)).toBeGreaterThanOrEqual(78);
  expect(inset("src/shell/TabBar.css", ".husk-tab-bar.husk-tab-bar-focus-mac")).toBe(header);
  expect(inset("src/shell/FocusBar.css", ".husk-tab-bar[data-focus-mode].husk-tab-bar-focus-mac")).toBe(header);
});

it("writes the Command Center chord in a tab's menu as the platform does", async () => {
  const open = vi.fn();
  const show = () => act(async () => root.render(createElement(CommandCenterContext.Provider, { value: open }, createElement(TabBar, props()))));
  const entry = async () => {
    await act(async () => container.querySelector<HTMLElement>('[role="tab"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((node) => node.textContent?.startsWith("Command Center…"))!;
  };
  await show();
  let item = await entry();
  expect(item.getAttribute("aria-keyshortcuts")).toBe("Meta+K");
  expect(item.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe("⌘K");
  await act(async () => root.unmount());
  platform.mac = false;
  root = createRoot(container);
  await show();
  item = await entry();
  expect(item.getAttribute("aria-keyshortcuts")).toBe("Control+K");
  expect(item.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe("Ctrl+K");
});
