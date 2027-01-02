// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ cwd: "/fixture/project", home: "/fixture/home", chats: new Set<string>(), prefs: { sessionRestoreEnabled: true } as Record<string, unknown> }));
vi.mock("./ai/terminalContext", () => ({
  getActiveTerminalCwd: () => state.cwd,
  useActiveTerminalCwd: () => state.cwd,
}));
vi.mock("./workspace/store", () => ({ getWorkspaceRoot: () => "" }));
vi.mock("./settings/preferences", () => ({ getPrefs: () => state.prefs }));
vi.mock("./toast/store", () => ({ toast: vi.fn() }));
vi.mock("./fs", () => ({ homeDir: async () => state.home }));
vi.mock("./ai/sessionStore", () => ({ renameSession: vi.fn(), tabSessionId: (id: number) => `tab-${id}`, hasSession: (id: string) => state.chats.has(id) }));
vi.mock("./terminal/registry", () => ({ disposeSession: vi.fn() }));
vi.mock("./Terminal", () => ({ TerminalView: () => null }));

import { useTerminalTabs, type TerminalTabsApi } from "./useTerminalTabs";
import { disposeSession } from "./terminal/registry";
import { findLeaf, leafIds } from "./terminal/paneUtils";
import { getClosedTerminals, resetClosedTerminalsForTests, retainClosedTerminal } from "./terminal/closedTerminals";
import { toast } from "./toast/store";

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
  state.cwd = "/fixture/project"; state.home = "/fixture/home"; state.chats.clear(); state.prefs = { sessionRestoreEnabled: true };
  resetClosedTerminalsForTests();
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

const savedSession = () => JSON.parse(localStorage.getItem("huskv2.session.v1")!);
const seed = (session: unknown) => localStorage.setItem("huskv2.session.v1", JSON.stringify(session));

it("keeps each tab's id across a restart, so its docked chat (tab-N) follows it", async () => {
  seed({ tabs: [{ id: 1, cwd: "/fixture/a" }, { id: 4, cwd: "/fixture/b" }, { id: 7, cwd: "/fixture/c" }], activeIndex: 1, nextId: 9 });
  await render();
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1, 4, 7]);
  expect(tabs.activeId).toBe(4);
  // A new tab never takes an id used in an earlier run (8 was, and closed),
  // nor one a saved terminal chat already has.
  state.chats.add("tab-9");
  await act(async () => { tabs.addTab(); });
  expect(tabs.tabs[3].id).toBe(10);
  expect(savedSession()).toMatchObject({ nextId: 11, tabs: [{ id: 1 }, { id: 4 }, { id: 7 }, { id: 10 }] });
});

it("starts one fresh shell instead of the saved layout when the startup preference asks for a fresh terminal", async () => {
  seed({ tabs: [{ id: 1, cwd: "/fixture/a" }, { id: 4, cwd: "/fixture/b" }], activeIndex: 1, nextId: 9 });
  state.prefs = { sessionRestoreEnabled: true, startupView: "terminal" };
  await render();
  expect(tabs.tabs).toHaveLength(1);
  expect(tabs.tabs[0].root).toMatchObject({ kind: "leaf" });
  expect(tabs.tabs[0].root.kind === "leaf" && tabs.tabs[0].root.restored).toBeFalsy();
  await act(async () => root.unmount());
  // Home and the previous workspace both bring the saved layout back.
  for (const startupView of ["home", "workspace"]) {
    seed({ tabs: [{ id: 1, cwd: "/fixture/a" }, { id: 4, cwd: "/fixture/b" }], activeIndex: 1, nextId: 9 });
    state.prefs = { sessionRestoreEnabled: true, startupView };
    root = createRoot(container);
    await render();
    expect(tabs.tabs.map((tab) => tab.id)).toEqual([1, 4]);
    await act(async () => root.unmount());
  }
  root = createRoot(container);
});

it("numbers tabs 1…n for a session saved before ids were kept, and repairs repeated or invalid ids", async () => {
  seed({ tabs: [{ cwd: "/fixture/a" }, { cwd: "/fixture/b" }], activeIndex: 0 });
  await render();
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1, 2]);
  await act(async () => { tabs.addTab(); });
  expect(tabs.tabs[2].id).toBe(3);

  await act(async () => root.unmount());
  root = createRoot(container);
  seed({ tabs: [{ id: 5, cwd: "/fixture/a" }, { id: 5, cwd: "/fixture/b" }, { id: -2, cwd: "/fixture/c" }, { id: 2.5, cwd: "/fixture/d" }], activeIndex: 0 });
  await render();
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([5, 6, 7, 8]);
});

it("gives a reopened tab its id back, so its chat follows it, unless an open tab has it", async () => {
  await render();
  await act(async () => { tabs.addTab(); });
  await act(async () => { tabs.addTab(); });
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1, 2, 3]);
  await act(async () => tabs.closeTab(2));
  await act(async () => { tabs.reopenClosed(); });
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1, 3, 2]);
  expect(tabs.activeId).toBe(2);
  // Closing the last pane closes the tab too: the same applies.
  await act(async () => tabs.closeLeaf(3, tabs.tabs[1].focused));
  await act(async () => { tabs.reopenClosed(); });
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1, 2, 3]);
  // A pane moved out into a tab of its own gets a new id.
  await act(async () => tabs.splitLeaf(1, tabs.tabs[0].focused, "row"));
  await act(async () => tabs.moveLeafToTab(1, tabs.tabs[0].focused));
  expect(tabs.tabs[3].id).toBe(4);
  // An entry whose id an open tab holds reopens under a new one: never two tabs with one id.
  retainClosedTerminal({ title: "stale", root: { kind: "leaf", id: 9001 }, focused: 9001, tabId: 1 }, "off");
  await act(async () => { tabs.reopenClosed(); });
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1, 2, 3, 4, 5]);
  expect(new Set(tabs.tabs.map((tab) => tab.id)).size).toBe(5);
});

async function openTabs(count: number) {
  await render();
  for (let index = 1; index < count; index += 1) await act(async () => { tabs.addTab(); });
  expect(tabs.tabs.map((tab) => tab.id)).toEqual(Array.from({ length: count }, (_, index) => index + 1));
}
const lastToast = () => vi.mocked(toast).mock.calls[vi.mocked(toast).mock.calls.length - 1][0];

it("closes several tabs in one update, remembers each under the retention policy, and says so once", async () => {
  state.prefs = { sessionRestoreEnabled: true, closedTerminalUndo: true, closedTerminalRetention: "2m" };
  await openTabs(5);
  await act(async () => tabs.setActiveId(4));
  await act(async () => tabs.closeTabs([5, 4, 2]));
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1, 3]);
  // The active tab closed: the nearest tab before it in the strip takes over.
  expect(tabs.activeId).toBe(3);
  // Closed in the order given, so the last is the newest in Recently closed.
  expect(getClosedTerminals().map((entry) => [entry.tabId, entry.live])).toEqual([[2, true], [4, true], [5, true]]);
  expect(disposeSession).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledOnce();
  expect(lastToast()).toMatchObject({ title: "Closed 3 terminals", icon: "terminal", group: "closed-terminals", detail: "2 min", message: "Their shells keep running for 2 minutes. Reopen with Cmd/Ctrl+Shift+T.", action: { label: "Reopen" } });
  // Reopen brings them back in strip order, and the current tab stays current.
  await act(async () => lastToast().action!.onClick());
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1, 3, 2, 4, 5]);
  expect(tabs.activeId).toBe(3);
  expect(getClosedTerminals()).toEqual([]);
});

it("ends shells past the live limit or with retention off, and leaves a fresh tab when every tab closes", async () => {
  state.prefs = { sessionRestoreEnabled: true, closedTerminalUndo: true, closedTerminalRetention: "30s" };
  await openTabs(5);
  const leavesOf = (ids: readonly number[]) => tabs.tabs.filter((tab) => ids.includes(tab.id)).flatMap((tab) => leafIds(tab.root));
  const first = leavesOf([1]);
  await act(async () => tabs.closeTabs([1, 2, 3, 4]));
  // Glyph keeps three closed shells running: the first closed, the oldest, ends.
  expect(getClosedTerminals().map((entry) => [entry.tabId, entry.live])).toEqual([[4, true], [3, true], [2, true], [1, false]]);
  expect(vi.mocked(disposeSession).mock.calls.map(([leaf]) => leaf)).toEqual(first);
  expect(lastToast().detail).toBeUndefined();
  expect(lastToast()).toMatchObject({ title: "Closed 4 terminals", message: "3 of their shells keep running for 30 seconds; the rest were ended. Reopen starts new shells for those." });

  state.prefs = { sessionRestoreEnabled: true, closedTerminalUndo: true, closedTerminalRetention: "off" };
  vi.mocked(disposeSession).mockClear();
  await act(async () => { tabs.addTab(); });
  const ids = tabs.tabs.map((tab) => tab.id);
  const leaves = leavesOf(ids);
  await act(async () => tabs.closeTabs(ids));
  expect(tabs.tabs).toHaveLength(1);
  expect(ids).not.toContain(tabs.tabs[0].id);
  expect(tabs.activeId).toBe(tabs.tabs[0].id);
  // Retention off ends these shells now; the three still running stay so.
  expect(vi.mocked(disposeSession).mock.calls.map(([leaf]) => leaf)).toEqual(leaves);
  expect(lastToast().detail).toBeUndefined();
  expect(lastToast()).toMatchObject({ title: "Closed 2 terminals", message: "Their shells were ended. Reopen starts new shells in the same folders." });
});

it("keeps each shell's deadline independent of dismissed and expired close notifications", async () => {
  vi.useFakeTimers();
  const store = await vi.importActual<typeof import("./toast/store")>("./toast/store");
  vi.mocked(toast).mockImplementationOnce(store.toast).mockImplementationOnce(store.toast);
  state.prefs = { closedTerminalUndo: true, closedTerminalRetention: "30s" };
  function WithNotifications() {
    const notices = store.useToasts();
    return createElement("section", null, createElement(Harness), createElement("output", null, notices.length));
  }
  try {
    await act(async () => root.render(createElement(WithNotifications)));
    await act(async () => { tabs.addTab(); tabs.addTab(); });
    const [first, second] = tabs.tabs.slice(1).map((tab) => tab.focused);
    await act(async () => { tabs.closeTabs([2]); });
    await act(async () => { vi.advanceTimersByTime(1000); tabs.closeTabs([3]); });
    expect(container.querySelector("output")?.textContent).toBe("2");
    expect(lastToast()).toMatchObject({ group: "closed-terminals", detail: "30 sec", action: { label: "Undo" } });
    await act(async () => store.dismissToast(vi.mocked(toast).mock.results[0].value));
    expect(container.querySelector("output")?.textContent).toBe("1");
    await act(async () => vi.advanceTimersByTime(6000));
    expect(container.querySelector("output")?.textContent).toBe("0");
    expect(disposeSession).not.toHaveBeenCalled();
    // The same operation used by the reopen shortcut reattaches the newest live shell.
    await act(async () => { expect(tabs.reopenClosed()).toBe(true); });
    expect(tabs.tabs[tabs.tabs.length - 1].focused).toBe(second);
    await act(async () => vi.advanceTimersByTime(22999));
    expect(disposeSession).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(1));
    expect(vi.mocked(disposeSession).mock.calls).toEqual([[first]]);
  } finally {
    resetClosedTerminalsForTests();
    vi.useRealTimers();
  }
});

it("gives one closed tab the notice × gives, keeps calls in one tick consistent, and stays quiet when notices are off", async () => {
  state.prefs = { sessionRestoreEnabled: true, closedTerminalUndo: true, closedTerminalRetention: "2m" };
  await openTabs(4);
  // Two closes in one tick: the second sees the first's result.
  await act(async () => { tabs.closeTabs([4]); tabs.closeTabs([3, 2]); });
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1]);
  expect(vi.mocked(toast).mock.calls.map(([options]) => options.title)).toEqual([expect.stringMatching(/^Closed (?!\d+ terminals)/), "Closed 2 terminals"]);
  expect(vi.mocked(toast).mock.calls[0][0].action!.label).toBe("Undo");
  await act(async () => tabs.closeTabs([99]));
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1]);
  state.prefs = { sessionRestoreEnabled: true, closedTerminalUndo: false, closedTerminalRetention: "2m" };
  vi.mocked(toast).mockClear();
  await act(async () => { tabs.addTab(); tabs.addTab(); });
  await act(async () => tabs.closeTabs(tabs.tabs.slice(1).map((tab) => tab.id)));
  expect(tabs.tabs.map((tab) => tab.id)).toEqual([1]);
  expect(toast).not.toHaveBeenCalled();
});

it("brings back each tab's title after a restart, whether renamed or taken from its folder", async () => {
  seed({ tabs: [
    { id: 1, cwd: "/fixture/a", title: "relay" },
    { id: 2, cwd: "/fixture/b", title: "Production", renamed: true },
    { id: 3, cwd: "/fixture/c" },
    { id: 4, cwd: "/fixture/d", title: "   " },
  ], activeIndex: 2, nextId: 5 });
  state.cwd = "";
  await render();
  expect(tabs.tabs.map((tab) => [tab.title, !!tab.renamed])).toEqual([["relay", false], ["Production", true], ["Terminal 3", false], ["Terminal 4", false]]);
  expect(savedSession().tabs.map((tab: { title?: string; renamed?: boolean }) => [tab.title, !!tab.renamed]))
    .toEqual([["relay", false], ["Production", true], ["Terminal 3", false], ["Terminal 4", false]]);
  // An automatic title still follows the folder once its tab is active; a renamed one stays.
  state.cwd = "/fixture/elsewhere";
  await act(async () => tabs.setActiveId(1));
  await act(async () => tabs.setActiveId(2));
  expect(tabs.tabs.slice(0, 2).map((tab) => tab.title)).toEqual(["elsewhere", "Production"]);
});

it("keeps a renamed tab's name when it is reopened, live or as a new shell, so its folder does not rename it", async () => {
  for (const retention of ["2m", "off"]) {
    state.prefs = { sessionRestoreEnabled: true, closedTerminalUndo: false, closedTerminalRetention: retention };
    state.cwd = "/fixture/project";
    resetClosedTerminalsForTests();
    await act(async () => root.unmount());
    localStorage.clear();
    root = createRoot(container);
    await openTabs(4);
    await act(async () => { tabs.renameTab(2, "Production"); tabs.renameTab(3, "Logs"); tabs.renameTab(4, "Build"); });
    // Each way a tab closes: ×, the tab's menu, and its last pane.
    await act(async () => tabs.closeTab(2));
    await act(async () => tabs.closeTabs([3]));
    await act(async () => tabs.closeLeaf(4, tabs.tabs[1].focused));
    await act(async () => { tabs.reopenClosed(); tabs.reopenClosed(); tabs.reopenClosed(); });
    state.cwd = "/fixture/elsewhere";
    for (const id of [4, 3, 2, 1]) await act(async () => tabs.setActiveId(id));
    expect(tabs.tabs.map((tab) => [tab.id, tab.title, !!tab.renamed])).toEqual([[1, "elsewhere", false], [4, "Build", true], [3, "Logs", true], [2, "Production", true]]);
  }
});
