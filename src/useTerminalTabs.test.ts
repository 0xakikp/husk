// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ cwd: "/fixture/project", home: "/fixture/home" }));
vi.mock("./ai/terminalContext", () => ({
  getActiveTerminalCwd: () => state.cwd,
  useActiveTerminalCwd: () => state.cwd,
}));
vi.mock("./workspace/store", () => ({ getWorkspaceRoot: () => "" }));
vi.mock("./settings/preferences", () => ({ getPrefs: () => ({ sessionRestoreEnabled: true }) }));
vi.mock("./fs", () => ({ homeDir: async () => state.home }));
vi.mock("./ai/sessionStore", () => ({ renameSession: vi.fn(), tabSessionId: (id: number) => `tab-${id}` }));
vi.mock("./terminal/registry", () => ({ disposeSession: vi.fn() }));
vi.mock("./Terminal", () => ({ TerminalView: () => null }));

import { useTerminalTabs, type TerminalTabsApi } from "./useTerminalTabs";
import { disposeSession } from "./terminal/registry";
import { findLeaf, leafIds } from "./terminal/paneUtils";

let tabs: TerminalTabsApi;
let root: Root;
let container: HTMLDivElement;
function Harness() {
  tabs = useTerminalTabs();
  // Deliberately simulate a caller forwarding an event. The hook must still
  // enforce the runtime directory contract even if a UI boundary regresses.
  return createElement("button", { onClick: event => tabs.addTab(event as unknown as string) }, "New tab");
}
async function render() {
  await act(async () => root.render(createElement(Harness)));
}
function lastCwd() {
  const pane = tabs.tabs[tabs.tabs.length - 1].root;
  if (pane.kind !== "leaf") throw new Error("Expected a terminal leaf");
  return pane.initialCwd;
}
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  state.cwd = "/fixture/project"; state.home = "/fixture/home";
  localStorage.clear();
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); localStorage.clear();
});

it("moves the live pane without disposing it, even when the old tab closes", async () => {
  await render();
  const first = tabs.tabs[0].focused;
  await act(async () => tabs.splitLeaf(1, first, "row"));
  const second = tabs.tabs[0].focused;
  await act(async () => tabs.splitLeaf(1, second, "col"));
  const focused = tabs.tabs[0].focused;
  const moved = findLeaf(tabs.tabs[0].root, second);
  await act(async () => tabs.moveLeafToTab(1, second));
  expect(tabs.tabs[1].root).toBe(moved);
  expect(tabs.activeId).toBe(tabs.tabs[1].id);
  expect(tabs.tabs[1].focused).toBe(second);
  expect(tabs.tabs[0].focused).toBe(focused);
  expect(leafIds(tabs.tabs[0].root)).toEqual([first, focused]);
  const saved = JSON.parse(localStorage.getItem("huskv2.session.v1")!);
  expect(saved.activeIndex).toBe(1);
  expect(saved.tabs[1].root.historyKey).toBe(moved!.historyKey);
  await act(async () => tabs.closeLeaf(1, second));
  expect(disposeSession).not.toHaveBeenCalled();
  await act(async () => tabs.closeTab(1));
  expect(disposeSession).not.toHaveBeenCalledWith(second);
  expect(tabs.tabs[0].root).toBe(moved);
});

it("maximizes temporarily, restores ratios, and leaves a usable source when moving the focused pane", async () => {
  await render();
  const first = tabs.tabs[0].focused;
  await act(async () => tabs.moveLeafToTab(1, first));
  expect(tabs.tabs).toHaveLength(1);
  await act(async () => tabs.splitLeaf(1, first, "row"));
  const second = tabs.tabs[0].focused;
  await act(async () => tabs.ratioLeaf(1, tabs.tabs[0].root.id, 0.32));
  const tree = tabs.tabs[0].root;
  await act(async () => tabs.toggleMaximizeLeaf(1, first));
  expect(tabs.tabs[0]).toMatchObject({ focused: first, maximized: true });
  await act(async () => tabs.toggleMaximizeLeaf(1, first));
  expect(tabs.tabs[0].root).toBe(tree);
  expect(tabs.tabs[0].maximized).toBe(false);
  await act(async () => tabs.toggleMaximizeLeaf(1, first));
  await act(async () => tabs.moveLeafToTab(1, first));
  expect(tabs.tabs[0]).toMatchObject({ focused: second, maximized: false });
  expect(tabs.tabs[1].root.id).toBe(first);
  expect(disposeSession).not.toHaveBeenCalled();
});

it("does not store an actual React click event as a launch directory or break autosave", async () => {
  await render();
  await act(async () => container.querySelector("button")!.click());
  expect(lastCwd()).toBe("/fixture/project");
  expect(() => JSON.stringify(tabs.tabs)).not.toThrow();
  const saved = JSON.parse(localStorage.getItem("huskv2.session.v1")!);
  expect(saved.tabs).toHaveLength(2);
  expect(saved.tabs[1].root.initialCwd).toBe("/fixture/project");
  await act(async () => root.render(null));
  await render();
  expect(tabs.tabs).toHaveLength(2);
  expect(lastCwd()).toBe("/fixture/project");
});

it("keeps explicit paths and no-argument keyboard/palette launches working", async () => {
  await render();
  await act(async () => { tabs.addTab("/fixture/work with spaces"); });
  expect(lastCwd()).toBe("/fixture/work with spaces");
  await act(async () => { tabs.addTab(); });
  expect(lastCwd()).toBe("/fixture/project");
});

it("falls back to home for invalid launch values when no terminal cwd is available", async () => {
  state.cwd = "";
  await render();
  const circular = { self: null as unknown }; circular.self = circular;
  await act(async () => { tabs.addTab(circular as unknown as string); });
  expect(lastCwd()).toBe("/fixture/home");
});

it("reopens a closed split pane in its original position and ratio, with a new tab as fallback", async () => {
  await render();
  const first = tabs.tabs[0].focused;
  await act(async () => tabs.splitLeaf(1, first, "col"));
  const second = tabs.tabs[0].focused;
  await act(async () => tabs.ratioLeaf(1, tabs.tabs[0].root.id, 0.3));
  await act(async () => tabs.closeLeaf(1, second));
  expect(leafIds(tabs.tabs[0].root)).toEqual([first]);
  await act(async () => { expect(tabs.reopenClosed()).toBe(true); });
  // Same tab, same direction, side and ratio; no extra tab.
  expect(tabs.tabs).toHaveLength(1);
  const restored = tabs.tabs[0].root;
  expect(restored).toMatchObject({ kind: "split", dir: "col", ratio: 0.3, a: { id: first } });
  expect(tabs.tabs[0].focused).toBe(leafIds(restored)[1]);
  expect(tabs.activeId).toBe(1);

  // Fallback: the sibling is gone (its tab was closed), so the pane opens as a tab.
  const nowSecond = leafIds(restored)[1];
  await act(async () => tabs.closeLeaf(1, nowSecond));
  await act(async () => tabs.addTab());
  await act(async () => tabs.closeTab(1));
  const before = tabs.tabs.length;
  await act(async () => { tabs.reopenClosed(); }); // reopens the closed tab 1 (newest)
  await act(async () => { tabs.reopenClosed(); }); // the pane: its home tab no longer exists
  expect(tabs.tabs.length).toBe(before + 2);
});
