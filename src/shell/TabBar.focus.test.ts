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
const exit = () => [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Exit Focus");
const review = () => container.querySelector<HTMLButtonElement>(".husk-tab-focus-review");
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

it("reduces the bar to the tabs and Exit Focus, and keeps the tabs working", async () => {
  const onExitFocus = vi.fn();
  const onSelectTerm = vi.fn();
  await render({ focusMode: true, onExitFocus, onSelectTerm });
  expect(container.querySelector(".husk-tab-new")).toBeNull();
  expect(container.querySelector('[aria-label="Terminal layout"]')).toBeNull();
  expect(container.querySelector(".husk-tab-actions-reserve")).toBeNull();
  expect([...container.querySelectorAll('[role="tab"]')].map((tab) => tab.getAttribute("aria-label"))).toEqual(["api", "relay, 2 panes"]);
  const button = exit()!;
  expect(button.closest('[role="group"]')!.getAttribute("aria-label")).toBe("Focus Mode");
  expect(button.getAttribute("aria-keyshortcuts")).toMatch(/^(Meta|Control)\+Shift\+Enter$/);
  expect(button.title).toMatch(/^Exit Focus Mode \(/);
  await act(async () => button.click());
  expect(onExitFocus).toHaveBeenCalledOnce();
  await act(async () => container.querySelector<HTMLElement>('[role="tab"][aria-label="api"]')!.click());
  expect(onSelectTerm).toHaveBeenCalledWith(1);
});

it("carries the window's drag region on its empty space only, never on a tab", async () => {
  await render({ focusMode: true });
  const strip = container.querySelector<HTMLElement>(".husk-tab-strip")!;
  const list = container.querySelector<HTMLElement>('[role="tablist"]')!;
  for (const element of [bar(), strip, list]) expect(element.getAttribute("data-tauri-drag-region")).toBe("");
  expect(bar().hasAttribute("data-focus-mode")).toBe(true);
  for (const element of container.querySelectorAll("[role=tab], button")) expect(element.hasAttribute("data-tauri-drag-region")).toBe(false);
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
  const controls = container.querySelector(".husk-tab-focus-actions .husk-window-controls")!;
  expect([...controls.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Minimize", "Maximize", "Close window"]);
});

it("keeps a waiting Ask Glyph review in sight, and opening it is the user's choice", async () => {
  const onFocusReview = vi.fn();
  await render({ focusMode: true, focusReviewCount: 0, onFocusReview });
  expect(review()).toBeNull();
  await render({ focusMode: true, focusReviewCount: 1, onFocusReview });
  expect(review()!.textContent).toBe("Review · 1");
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

it("is the ordinary bar outside Focus: no drag region, the new-tab button and the layout actions", async () => {
  await render({ focusMode: false, focusReviewCount: 2, onFocusReview: vi.fn() });
  for (const element of container.querySelectorAll("[data-tauri-drag-region]")) throw new Error(`drag region on ${element.className}`);
  expect(bar().hasAttribute("data-focus-mode")).toBe(false);
  expect(bar().classList.contains("husk-tab-bar-focus")).toBe(false);
  expect(container.querySelector(".husk-tab-new")).not.toBeNull();
  expect(container.querySelector('[aria-label="Terminal layout"]')).not.toBeNull();
  expect(exit()).toBeUndefined();
  expect(review()).toBeNull();
});

it("gives the Focus bar on macOS the title bar's traffic-light inset in the classic look", () => {
  const inset = (file: string, selector: string) =>
    new RegExp(`^${selector.replace(/\./g, "\\.")}\\s*\\{\\s*padding-left:\\s*(\\d+)px`, "m").exec(readFileSync(resolve(file), "utf8"))?.[1];
  expect(Number(inset("src/shell/AppHeader.css", ".husk-app-header-mac"))).toBeGreaterThanOrEqual(78);
  expect(inset("src/shell/TabBar.css", ".husk-tab-bar.husk-tab-bar-focus-mac")).toBe(inset("src/shell/AppHeader.css", ".husk-app-header-mac"));
});
