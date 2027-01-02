// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TerminalSessionStatus } from "./terminal/sessionLifecycle";
import type { ScrollNavigationSnapshot, TerminalScrollNavigation } from "./terminal/scrollNavigation";

const state = vi.hoisted(() => ({ aiEnabled: false, selected: "", activePtyId: 420, status: { state: "ready" } as TerminalSessionStatus, statusListeners: new Set<() => void>(), handles: new Map<number, Record<string, ReturnType<typeof vi.fn>>>() }));
vi.mock("./settings/preferences", async (importOriginal) => ({ ...await importOriginal<typeof import("./settings/preferences")>(), usePrefs: () => ({
  aiEnabled: state.aiEnabled, terminalWelcomeEnabled: true, terminalWelcomeScope: "every", userName: "Aki",
  terminalTheme: "husk", theme: "dark", accentColor: "#11c700",
  background: { enabled: false, path: "", dir: "", opacity: 30, blur: 0, fit: "cover" },
}) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ readText: vi.fn(async () => ""), writeText: vi.fn(async () => {}) }));
vi.mock("./ai/terminalContext", () => ({ getPromptPosition: () => null, isCommandRunning: () => false, getActiveTerminalDraft: () => "" }));
vi.mock("./ai/terminalTarget", () => ({ captureTerminalTarget: vi.fn(() => ({ ptyId: state.activePtyId, isRemote: false, host: null, cwd: "/workspace" })) }));
vi.mock("./terminal/stageScreenCommand", () => ({ captureScreenCommandTarget: vi.fn(() => null), stageScreenCommand: vi.fn() }));
vi.mock("./shellHistory", async (importOriginal) => ({ ...await importOriginal<typeof import("./shellHistory")>(), getShellHistory: vi.fn(async () => []) }));
vi.mock("./terminal/TerminalSelectionActions", () => ({ TerminalSelectionActions: () => null }));
vi.mock("./TerminalHistory", () => ({ TerminalHistoryPanel: (props: { entries: string[]; loading: boolean; loadError?: string; onRetry?: () => void; onClose: () => void }) => createElement("div", { "data-testid": "history-panel", "data-loading": String(props.loading) },
  "History picker", ...props.entries.map((command) => createElement("span", { key: command, "data-history-command": true }, command)),
  props.loadError && createElement("p", { role: "alert" }, props.loadError),
  createElement("button", { onClick: props.onRetry, "data-history-retry": true }, "Retry"),
  createElement("button", { onClick: props.onClose, "data-history-close": true }, "Close"),
) }));
vi.mock("./terminal/AutocompleteBar", () => ({ AutocompleteBar: () => null }));
vi.mock("./terminal/useAutocomplete", () => ({ useAutocomplete: () => ({ state: { visible: false }, stateRef: { current: { visible: false } }, scheduleCheck: vi.fn(), accept: vi.fn(), navigate: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("./notes/AiNoteCaptureMenu", () => ({ AiNoteCaptureMenu: () => null }));
vi.mock("./notes/aiCapture", () => ({ createAiNote: vi.fn() }));
vi.mock("./notes/captureToast", () => ({ showVaultCaptureToast: vi.fn() }));
vi.mock("./toast", () => ({ toast: vi.fn() }));
vi.mock("./terminal/registry", () => ({
  createSession: vi.fn(async (leafId: number) => { initializeTerminalWelcome(leafId); }), attachSession: vi.fn(), detachSession: vi.fn(),
  setSessionVisible: vi.fn(), setSessionFocused: vi.fn(), setSessionActive: vi.fn(), setSessionCallbacks: vi.fn(),
  registerTerminalLogsOpener: vi.fn(() => () => {}), getSessionHandle: vi.fn((leafId: number) => state.handles.get(leafId)),
  getSessionStatus: vi.fn(() => state.status), subscribeSessionStatus: vi.fn((_leafId: number, listener: () => void) => {
    state.statusListeners.add(listener); return () => { state.statusListeners.delete(listener); };
  }),
  checkSessionHealth: vi.fn(async () => {}), restartSession: vi.fn(async () => {}),
}));

import { TerminalView } from "./Terminal";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { getShellHistory, type HistoryRow } from "./shellHistory";
import { stageScreenCommand } from "./terminal/stageScreenCommand";
import { clearWorkflowCaptureRequest, getWorkflowCaptureRequest } from "./workflows/captureRequest";
import { checkSessionHealth, createSession, restartSession, setSessionActive, setSessionCallbacks, setSessionFocused, setSessionVisible } from "./terminal/registry";
import { disposeTerminalWelcome, getTerminalWelcome, initializeTerminalWelcome, observeTerminalWelcomePrompt } from "./terminal/terminalWelcomeState";
import { CommandCenterContext, commandCenterShortcut } from "./shell/menuShortcuts";

let root: Root;
let container: HTMLDivElement;
function handle(leafId: number) {
  const value = {
    getTerm: vi.fn(() => null), getSelection: vi.fn(() => state.selected), hasSelection: vi.fn(() => Boolean(state.selected)),
    getLastCommandRun: vi.fn(() => null), getPtyId: vi.fn(() => leafId * 10), getRecentHistory: vi.fn<() => HistoryRow[]>(() => []), focus: vi.fn(),
    write: vi.fn(), typeText: vi.fn(), clear: vi.fn(), clearSearch: vi.fn(), search: vi.fn(), clearSelection: vi.fn(), selectAll: vi.fn(),
  };
  state.handles.set(leafId, value); return value;
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  state.aiEnabled = false; state.selected = ""; state.activePtyId = 420; state.handles.clear();
  state.status = { state: "ready" }; state.statusListeners.clear();
  vi.mocked(getShellHistory).mockReset().mockResolvedValue([]);
  clearWorkflowCaptureRequest();
  vi.spyOn(console, "log").mockImplementation(() => {});
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove();
  for (const leafId of state.handles.keys()) disposeTerminalWelcome(leafId);
});

async function render(leafIds = [73], openCommandCenter: (() => void) | null = null) {
  leafIds.forEach(handle);
  await act(async () => root.render(createElement(CommandCenterContext.Provider, { value: openCommandCenter }, createElement("div", {}, ...leafIds.map((leafId, index) => createElement(TerminalView, {
    key: leafId, leafId, active: index === leafIds.length - 1, canClose: true, onClose: vi.fn(), onSplit: vi.fn(),
  }))))));
}
async function openMenu(index = 0) {
  const terminal = container.querySelectorAll(".terminal-host")[index]; expect(terminal).toBeDefined();
  await act(async () => terminal.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 100 })));
}
/** An entry's label: its text without the shortcut hint, which is aria-hidden. */
const menuLabel = (item: Element) => [...item.childNodes]
  .filter((node) => !(node instanceof Element && node.getAttribute("aria-hidden") === "true")).map((node) => node.textContent).join("").trim();
const menuLabels = () => [...container.querySelectorAll<HTMLButtonElement>('[role="menu"] button')].map(menuLabel);
function menuButton(label: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('[role="menu"] button')].find((item) => menuLabel(item) === label);
  expect(button, `Expected context-menu action: ${label}`).toBeDefined(); return button!;
}
function expectNoShellMutation() {
  expect(invoke).not.toHaveBeenCalled(); expect(stageScreenCommand).not.toHaveBeenCalled();
  for (const terminal of state.handles.values()) {
    expect(terminal.write).not.toHaveBeenCalled(); expect(terminal.typeText).not.toHaveBeenCalled(); expect(terminal.clear).not.toHaveBeenCalled();
  }
}

function pendingHistory() {
  let resolve!: (rows: HistoryRow[]) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<HistoryRow[]>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const historyCommands = () => [...container.querySelectorAll('[data-history-command]')].map((node) => node.textContent);
async function openHistory() { await act(async () => vi.mocked(setSessionCallbacks).mock.lastCall![1].onHistoryOpen?.()); }

function controlledAnimationFrames() {
  const pending = new Map<number, FrameRequestCallback>();
  let nextId = 0;
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((callback) => {
    const id = ++nextId;
    pending.set(id, callback);
    return id;
  });
  const cancel = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => { pending.delete(id); });
  return { pending, cancel, flush: async () => {
    await act(async () => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(0);
    });
  } };
}

function handleWithNavigation(leafId = 73) {
  const snapshot: ScrollNavigationSnapshot = {
    enabled: true, viewportRow: 30, baseRow: 30, rows: 5, atBottom: true,
    hasNewOutput: false, commands: [], currentCommandId: null, canGoBack: false, notice: null, peek: null,
  };
  const navigation = {
    getSnapshot: () => snapshot, subscribe: () => () => {},
    setActive: vi.fn(), cancelPeek: vi.fn(),
  } as unknown as TerminalScrollNavigation;
  const terminal = Object.assign(handle(leafId), { getNavigation: vi.fn(() => navigation) });
  return { terminal, navigation };
}

function expectInputAllowed(callbacks: Parameters<typeof setSessionCallbacks>[1]) {
  for (const phase of ["keydown", "keypress", "keyup"]) {
    const event = new KeyboardEvent(phase, { key: "x", bubbles: true, cancelable: true });
    expect(callbacks.onKey?.(event)).toBeUndefined();
    expect(event.defaultPrevented).toBe(false);
  }
}

it("blocks every native key phase immediately after navigation opens, before its focus frame runs", async () => {
  const frames = controlledAnimationFrames();
  await render();
  const callbacks = vi.mocked(setSessionCallbacks).mock.lastCall![1];
  expectInputAllowed(callbacks);
  await act(async () => {
    callbacks.onNavigationOpen?.();
    // Check in the same native-event turn, before React commits or the rail can focus.
    for (const phase of ["keydown", "keypress", "keyup"]) {
      const event = new KeyboardEvent(phase, { key: "x", bubbles: true, cancelable: true });
      const stop = vi.spyOn(event, "stopPropagation");
      expect(callbacks.onKey?.(event)).toBe(false);
      expect(event.defaultPrevented).toBe(true);
      expect(stop).toHaveBeenCalledOnce();
    }
  });
  expect(frames.pending.size).toBe(1);
  expect(state.handles.get(73)!.focus).not.toHaveBeenCalled();
  // An unavailable rail must release the temporary guard instead of disabling typing.
  await frames.flush();
  expectInputAllowed(callbacks);
  expectNoShellMutation();
});

it("returns keyboard input to the terminal after navigation focus is cancelled with Escape", async () => {
  const frames = controlledAnimationFrames();
  const { terminal, navigation } = handleWithNavigation();
  await act(async () => root.render(createElement(TerminalView, { leafId: 73, active: true })));
  const terminalInput = document.createElement("textarea");
  container.querySelector(".terminal-host")!.append(terminalInput);
  terminal.focus.mockImplementation(() => terminalInput.focus());
  const callbacks = vi.mocked(setSessionCallbacks).mock.lastCall![1];
  await act(async () => callbacks.onNavigationOpen?.());
  expect(callbacks.onKey?.(new KeyboardEvent("keypress", { key: "x", cancelable: true }))).toBe(false);
  await frames.flush();
  const rail = container.querySelector<HTMLInputElement>(".terminal-navigation input[type=range]")!;
  expect(document.activeElement).toBe(rail);
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  await act(async () => rail.dispatchEvent(escape));
  expect(escape.defaultPrevented).toBe(true);
  expect(navigation.cancelPeek).toHaveBeenCalled();
  expect(terminal.focus).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(terminalInput);
  expectInputAllowed(callbacks);
  expectNoShellMutation();
});

it("cancels a pending navigation focus request when its pane becomes inactive and restores typing on return", async () => {
  const frames = controlledAnimationFrames();
  const { terminal, navigation } = handleWithNavigation();
  const view = (active: boolean) => createElement("div", {},
    createElement("button", { "data-next-pane-focus": true }, "Other pane"),
    createElement(TerminalView, { leafId: 73, active }),
  );
  await act(async () => root.render(view(true)));
  const callbacks = vi.mocked(setSessionCallbacks).mock.lastCall![1];
  await act(async () => callbacks.onNavigationOpen?.());
  const pendingFocusFrame = [...frames.pending.keys()][0];
  const other = container.querySelector<HTMLButtonElement>("[data-next-pane-focus]")!;
  other.focus();
  await act(async () => root.render(view(false)));
  expect(frames.cancel).toHaveBeenCalledWith(pendingFocusFrame);
  expect(navigation.setActive).toHaveBeenLastCalledWith(false);
  expect(container.querySelector(".terminal-navigation")).toBeNull();
  await frames.flush();
  expect(document.activeElement).toBe(other);
  expect(terminal.focus).not.toHaveBeenCalled();
  expectInputAllowed(callbacks);
  await act(async () => root.render(view(true)));
  expect(navigation.setActive).toHaveBeenLastCalledWith(true);
  expectInputAllowed(vi.mocked(setSessionCallbacks).mock.lastCall![1]);
  expectNoShellMutation();
});

it("shows current-session history immediately and merges saved history without mutating the shell", async () => {
  const pending = pendingHistory(); vi.mocked(getShellHistory).mockReturnValueOnce(pending.promise);
  await render(); state.handles.get(73)!.getRecentHistory.mockReturnValue([{ command: "live command", timestamp: 200 }]);
  await openHistory();
  expect(historyCommands()).toEqual(["live command"]);
  expect(container.querySelector('[data-testid="history-panel"]')?.getAttribute("data-loading")).toBe("true");
  await act(async () => pending.resolve([{ command: "saved command", timestamp: 100 }]));
  expect(historyCommands()).toEqual(["live command", "saved command"]);
  expect(container.querySelector('[data-testid="history-panel"]')?.getAttribute("data-loading")).toBe("false");
  expectNoShellMutation();
});

it("does not warn when a new shell has saved no history yet", async () => {
  // The native reader answers a missing history file with an empty list.
  vi.mocked(getShellHistory).mockResolvedValueOnce([]);
  await render(); state.handles.get(73)!.getRecentHistory.mockReturnValue([{ command: "live command", timestamp: 200 }]);
  await openHistory();
  expect(historyCommands()).toEqual(["live command"]);
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expectNoShellMutation();
});

it("retains live history on disk failure and retries visibly", async () => {
  vi.mocked(getShellHistory).mockRejectedValueOnce(new Error("permission denied")).mockResolvedValueOnce([{ command: "saved command", timestamp: 100 }]);
  await render(); state.handles.get(73)!.getRecentHistory.mockReturnValue([{ command: "live command", timestamp: 200 }]);
  await openHistory();
  expect(historyCommands()).toEqual(["live command"]);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Could not read saved shell history");
  await act(async () => container.querySelector<HTMLButtonElement>('[data-history-retry]')!.click());
  expect(historyCommands()).toEqual(["live command", "saved command"]);
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expectNoShellMutation();
});

it.each(["success", "failure"])("ignores a stale history %s after the picker is reopened", async (outcome) => {
  const old = pendingHistory(), recent = pendingHistory();
  vi.mocked(getShellHistory).mockReturnValueOnce(old.promise).mockReturnValueOnce(recent.promise);
  await render(); await openHistory();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-history-close]')!.click());
  await openHistory();
  await act(async () => recent.resolve([{ command: "new result", timestamp: 200 }]));
  await act(async () => { if (outcome === "success") old.resolve([{ command: "stale result", timestamp: 100 }]); else old.reject(new Error("stale error")); });
  expect(historyCommands()).toEqual(["new result"]);
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expectNoShellMutation();
});

it("discards history loads when the underlying PTY is replaced", async () => {
  const pending = pendingHistory(); vi.mocked(getShellHistory).mockReturnValueOnce(pending.promise);
  await render(); await openHistory();
  state.handles.get(73)!.getPtyId.mockReturnValue(999);
  await act(async () => { state.status = { state: "ready" }; state.statusListeners.forEach((listener) => listener()); });
  await act(async () => pending.resolve([{ command: "old PTY result", timestamp: 100 }]));
  expect(container.querySelector('[data-testid="history-panel"]')).toBeNull();
  expectNoShellMutation();
});

it("refreshes parent callbacks without stealing focus from pane resize controls", async () => {
  handle(73);
  const firstFocus = vi.fn();
  const renderTerminal = async (onFocus: () => void, onCwd: (cwd: string) => void) => {
    await act(async () => root.render(createElement("div", {},
      createElement("button", { type: "button", "data-resize-control": true }, "Resize panes"),
      createElement(TerminalView, { leafId: 73, active: true, onFocus, onCwd }),
    )));
  };
  await renderTerminal(firstFocus, vi.fn());
  expect(setSessionFocused).toHaveBeenCalledExactlyOnceWith(73, true);
  vi.mocked(setSessionFocused).mockClear(); vi.mocked(setSessionActive).mockClear();
  const control = container.querySelector<HTMLButtonElement>("[data-resize-control]")!;
  control.focus();
  const latestFocus = vi.fn(); const latestCwd = vi.fn();
  await renderTerminal(latestFocus, latestCwd);
  expect(document.activeElement).toBe(control);
  expect(setSessionFocused).not.toHaveBeenCalled();
  expect(setSessionActive).not.toHaveBeenCalled();
  expect(createSession).toHaveBeenCalledOnce();
  const calls = vi.mocked(setSessionCallbacks).mock.calls;
  const callbacks = calls[calls.length - 1][1];
  callbacks.onFocus?.(); callbacks.onCwd?.("/new-directory");
  expect(latestFocus).toHaveBeenCalledOnce(); expect(firstFocus).not.toHaveBeenCalled();
  expect(latestCwd).toHaveBeenCalledExactlyOnceWith("/new-directory");
});

it("still updates registry focus and active state when a terminal is genuinely activated", async () => {
  handle(73);
  const onFocus = vi.fn();
  await act(async () => root.render(createElement(TerminalView, { leafId: 73, active: false, onFocus })));
  expect(setSessionFocused).toHaveBeenCalledExactlyOnceWith(73, false);
  expect(setSessionActive).toHaveBeenCalledExactlyOnceWith(73, false);
  vi.mocked(setSessionFocused).mockClear(); vi.mocked(setSessionActive).mockClear();
  await act(async () => root.render(createElement(TerminalView, { leafId: 73, active: true, onFocus })));
  expect(setSessionFocused).toHaveBeenCalledExactlyOnceWith(73, true);
  expect(setSessionActive).toHaveBeenCalledExactlyOnceWith(73, true);
  expect(createSession).toHaveBeenCalledOnce();
});

it("reports an unfocused pane of the shown tab as visible, so the registry keeps fitting it", async () => {
  handle(73);
  vi.mocked(setSessionVisible).mockClear();
  await act(async () => root.render(createElement(TerminalView, { leafId: 73, active: false, visible: true })));
  expect(setSessionActive).toHaveBeenLastCalledWith(73, false);
  expect(setSessionVisible).toHaveBeenCalledExactlyOnceWith(73, true);
  vi.mocked(setSessionVisible).mockClear();
  // Focus arriving changes nothing on screen; the tab hiding does.
  await act(async () => root.render(createElement(TerminalView, { leafId: 73, active: true, visible: true })));
  expect(setSessionVisible).not.toHaveBeenCalled();
  await act(async () => root.render(createElement(TerminalView, { leafId: 73, active: true, visible: false })));
  expect(setSessionVisible).toHaveBeenCalledExactlyOnceWith(73, false);
});

it("treats a terminal given no visibility as visible exactly when it is active", async () => {
  handle(73);
  vi.mocked(setSessionVisible).mockClear();
  await act(async () => root.render(createElement(TerminalView, { leafId: 73, active: false })));
  expect(setSessionVisible).toHaveBeenCalledExactlyOnceWith(73, false);
  vi.mocked(setSessionVisible).mockClear();
  await act(async () => root.render(createElement(TerminalView, { leafId: 73, active: true })));
  expect(setSessionVisible).toHaveBeenCalledExactlyOnceWith(73, true);
});

it("opens terminal find from the session callback and resumes typing when the terminal is clicked", async () => {
  await render();
  const terminal = state.handles.get(73)!;
  const callbacks = vi.mocked(setSessionCallbacks).mock.lastCall![1];
  await act(async () => callbacks.onSearchOpen?.());
  const input = container.querySelector<HTMLInputElement>('.term-search input');
  expect(input).not.toBeNull();
  expect(callbacks.onKey?.(new KeyboardEvent('keydown', { key: 'x' }))).toBe(false);

  await act(async () => input!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  expect(terminal.focus).not.toHaveBeenCalled();
  expect(container.querySelector('.term-search')).not.toBeNull();

  await act(async () => container.querySelector('.terminal-host')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  expect(container.querySelector('.term-search')).toBeNull();
  expect(terminal.clearSearch).toHaveBeenCalledOnce();
  expect(terminal.focus).toHaveBeenCalledOnce();
  expect(callbacks.onKey?.(new KeyboardEvent('keydown', { key: 'x' }))).toBeUndefined();
  expectNoShellMutation();
});

it("discards a hidden tab's search without stealing focus from the next tab", async () => {
  const terminal = handle(73);
  const view = (active: boolean) => createElement(TerminalView, { leafId: 73, active });
  await act(async () => root.render(view(true)));
  const callbacks = vi.mocked(setSessionCallbacks).mock.lastCall![1];
  await act(async () => callbacks.onSearchOpen?.('error'));
  expect(container.querySelector('.term-search')).not.toBeNull();
  expect(callbacks.onKey?.(new KeyboardEvent('keydown', { key: 'a' }))).toBe(false);
  await act(async () => root.render(view(false)));
  expect(container.querySelector('.term-search')).toBeNull();
  expect(terminal.clearSearch).toHaveBeenCalledOnce();
  expect(terminal.focus).not.toHaveBeenCalled();
  await act(async () => root.render(view(true)));
  const reactivated = vi.mocked(setSessionCallbacks).mock.lastCall![1];
  expect(reactivated.onKey?.(new KeyboardEvent('keydown', { key: 'a' }))).toBeUndefined();
  expectNoShellMutation();
});

it("activates an inactive split before focusing its terminal when its welcome is dismissed", async () => {
  const inactive = handle(91);
  const active = handle(42);
  const order: string[] = [];
  const onFocus = vi.fn(() => { order.push("activate"); });
  inactive.focus.mockImplementation(() => { order.push("focus"); });
  await act(async () => root.render(createElement("div", {},
    createElement(TerminalView, { leafId: 91, active: false, onFocus }),
    createElement(TerminalView, { leafId: 42, active: true }),
  )));
  await act(async () => {
    observeTerminalWelcomePrompt(91, "/first", true);
    observeTerminalWelcomePrompt(42, "/second", true);
  });
  const dismiss = container.querySelectorAll<HTMLButtonElement>('[aria-label="Dismiss terminal welcome"]');
  expect(dismiss).toHaveLength(2);
  await act(async () => {
    dismiss[0].dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    dismiss[0].click();
  });
  expect(order).toEqual(["activate", "focus"]);
  expect(onFocus).toHaveBeenCalledOnce();
  expect(inactive.focus).toHaveBeenCalledOnce();
  expect(active.focus).not.toHaveBeenCalled();
  expect(getTerminalWelcome(91)?.visible).toBe(false);
  expect(getTerminalWelcome(42)?.visible).toBe(true);
  expectNoShellMutation();
});

it("dismisses the restore summary automatically without a second close button", async () => {
  vi.useFakeTimers();
  try {
    handle(91);
    await act(async () => root.render(createElement(TerminalView, { leafId: 91, restored: true })));
    expect(container.querySelector(".terminal-restore-note button")).toBeNull();
    await act(async () => { vi.advanceTimersByTime(4900); });
    expect(container.querySelector(".terminal-restore-note")).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(container.querySelector(".terminal-restore-note")).toBeNull();
    expectNoShellMutation();
  } finally {
    vi.useRealTimers();
  }
});

it("permanently excludes a restored terminal even when its summary prop is later removed", async () => {
  handle(91);
  await act(async () => root.render(createElement(TerminalView, { leafId: 91, restored: true })));
  await act(async () => observeTerminalWelcomePrompt(91, "/restored", true));
  expect(getTerminalWelcome(91)?.visible).toBe(false);
  expect(container.querySelector(".terminal-welcome")).toBeNull();
  await act(async () => root.render(createElement(TerminalView, { leafId: 91, restored: false })));
  await act(async () => observeTerminalWelcomePrompt(91, "/restored", true));
  expect(getTerminalWelcome(91)?.visible).toBe(false);
  expect(container.querySelector(".terminal-welcome")).toBeNull();
  expectNoShellMutation();
});

it("no longer offers Saved fixes, which was removed in Phase 08C", async () => {
  await render(); await openMenu();
  expect(container.textContent).not.toContain("Saved fixes");
  expect(container.textContent).not.toContain("Explain here"); expect(container.textContent).not.toContain("Save selection to Vault");
  expectNoShellMutation();
});

it("copies the clicked pane's last command without writing to either shell", async () => {
  await render([91, 42]);
  state.handles.get(91)!.getLastCommandRun.mockReturnValue({ command: "pwd", output: "/work", exitCode: 0, at: 1 });
  await openMenu(0);
  await act(async () => menuButton("Copy last command").click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith("pwd");
  expectNoShellMutation();
});

it("keeps standard context actions available with AI disabled", async () => {
  await render(); await openMenu();
  for (const label of ["Copy", "Paste", "Select all", "Clear screen", "Erase scrollback…", "Find…", "Search command history…", "Split right", "Split down", "Close pane"]) expect(menuButton(label).disabled).toBe(false);
  await act(async () => menuButton("Search command history…").click());
  expect(getShellHistory).toHaveBeenCalledOnce(); expect(container.querySelector('[data-testid="history-panel"]')).not.toBeNull();
  expectNoShellMutation();
});

it("names Recall with its Ctrl+R chord, kept out of the entry's name, and offers no Command Center where none is provided", async () => {
  await render(); await openMenu();
  const history = menuButton("Search command history…");
  expect(history.getAttribute("aria-keyshortcuts")).toBe("Control+R");
  expect(history.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe("Ctrl+R");
  expect(history.querySelector('[data-slot="context-menu-shortcut"]')?.getAttribute("aria-hidden")).toBe("true");
  expect(menuLabels()).not.toContain("Command Center…");
  expect(menuLabels().filter((label) => label === "Search command history…")).toHaveLength(1);
});

it("ends with the Command Center, once, when the workspace offers it, closing the menu before the palette opens", async () => {
  const open = vi.fn();
  await render([73], open); await openMenu();
  expect(menuLabels().slice(-1)[0]).toBe("Command Center…");
  expect(menuLabels().filter((label) => label === "Command Center…")).toHaveLength(1);
  const item = menuButton("Command Center…");
  expect(item.previousElementSibling?.getAttribute("role")).toBe("separator");
  expect(item.getAttribute("aria-keyshortcuts")).toBe(commandCenterShortcut().aria);
  expect(item.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe(commandCenterShortcut().label);
  await act(async () => item.click());
  expect(open).toHaveBeenCalledExactlyOnceWith();
  expect(container.querySelector('[role="menu"]')).toBeNull();
  expect(getShellHistory).not.toHaveBeenCalled();
  expectNoShellMutation();
});

it("preserves selected-text AI/Vault actions and ordinary Copy behavior", async () => {
  state.aiEnabled = true; state.selected = "npm test";
  await render(); await openMenu();
  for (const label of ["Explain here", "Review before running…", "Modify command with AI…", "Save selection to Vault", "Append selection to existing note…"]) expect(menuButton(label).disabled).toBe(false);
  await act(async () => menuButton("Copy").click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith("npm test");
  expect(container.querySelector('[role="menu"]')).toBeNull(); expectNoShellMutation();
});

it("captures the right-click selection snapshot for a workflow with AI disabled", async () => {
  state.selected = "$ printf hello\nhello\nprintf again "; await render(); await openMenu();
  const exactText = state.selected; state.selected = "later selection";
  await act(async () => menuButton("Add to workflow…").click());
  expect(getWorkflowCaptureRequest()).toEqual({ id: expect.any(Number), text: exactText, source: "terminal-selection" });
  expect(container.querySelector('[role="menu"]')).toBeNull(); expectNoShellMutation();
});

it("does not offer workflow capture when there is no selected terminal text", async () => {
  await render(); await openMenu();
  expect(container.textContent).not.toContain("Add to workflow…"); expect(getWorkflowCaptureRequest()).toBeNull(); expectNoShellMutation();
});

it("observes connection health and binds recovery to the visible terminal leaf", async () => {
  await render([91, 42]);
  expect(container.querySelector('[aria-label="Terminal connection status"]')).toBeNull();
  await act(async () => {
    state.status = { state: "unresponsive", message: "Connection check timed out" };
    for (const listener of [...state.statusListeners]) listener();
  });
  const notices = container.querySelectorAll('[aria-label="Terminal connection status"]');
  expect(notices).toHaveLength(1);
  expect(notices[0].textContent).toContain("Connection check timed out");
  const noticeButton = (text: string) => [...notices[0].querySelectorAll("button")].find((node) => node.textContent === text)!;
  await act(async () => noticeButton("Check again").click());
  expect(checkSessionHealth).toHaveBeenCalledExactlyOnceWith(42);
  await act(async () => noticeButton("Restart shell…").click());
  expect(restartSession).not.toHaveBeenCalled();
  await act(async () => noticeButton("Restart shell").click());
  expect(restartSession).toHaveBeenCalledExactlyOnceWith(42);
  expectNoShellMutation();
});

it("removes recovery chrome when health returns and unsubscribes on unmount", async () => {
  state.status = { state: "slow-start" }; await render();
  expect(container.querySelector('[aria-label="Terminal connection status"]')).not.toBeNull();
  await act(async () => {
    state.status = { state: "ready" };
    for (const listener of [...state.statusListeners]) listener();
  });
  expect(container.querySelector('[aria-label="Terminal connection status"]')).toBeNull();
  await act(async () => root.render(null));
  expect(state.statusListeners.size).toBe(0);
  expect(checkSessionHealth).not.toHaveBeenCalled(); expect(restartSession).not.toHaveBeenCalled();
});

it("gives a pane the active role when its terminal gets the keyboard by any route, and only its terminal", async () => {
  const onFocus = [vi.fn(), vi.fn()];
  for (const leafId of [1, 2]) handle(leafId);
  await act(async () => root.render(createElement("div", {}, ...[1, 2].map((leafId, index) => createElement(TerminalView, {
    key: leafId, leafId, active: index === 1, canClose: true, onClose: vi.fn(), onSplit: vi.fn(), onFocus: onFocus[index],
  })))));
  const hosts = [...container.querySelectorAll<HTMLElement>(".terminal-host")];
  // xterm's own input, reached by Tab or assistive technology rather than a click.
  const input = (host: HTMLElement) => {
    const textarea = document.createElement("textarea");
    textarea.className = "xterm-helper-textarea";
    host.append(textarea);
    return textarea;
  };
  await act(async () => input(hosts[0]).focus());
  expect(onFocus[0]).toHaveBeenCalledOnce();
  // The active pane already has the role.
  await act(async () => input(hosts[1]).focus());
  expect(onFocus[1]).not.toHaveBeenCalled();
  // A control of the pane outside its terminal, such as an overlay, is not the terminal.
  const overlay = document.createElement("button");
  hosts[0].parentElement!.append(overlay);
  await act(async () => overlay.focus());
  expect(onFocus[0]).toHaveBeenCalledOnce();
});

const keydown = async (target: Element, key: string) => {
  await act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
};

it("takes the keyboard while open so keys move through the menu, and gives it back on Escape", async () => {
  await render();
  await openMenu();
  const menu = container.querySelector<HTMLElement>('.ectx-menu[aria-label="Terminal"]')!;
  expect(document.activeElement).toBe(menu);
  for (const button of menu.querySelectorAll("button")) expect(button.getAttribute("role"), button.textContent ?? "").toMatch(/^menuitem/);
  await keydown(menu, "ArrowDown");
  expect(document.activeElement?.textContent?.trim()).toBe("Copy");
  await keydown(document.activeElement!, "p");
  expect(document.activeElement?.textContent?.trim()).toBe("Paste");
  const terminal = state.handles.get(73)!;
  terminal.focus.mockClear();
  await keydown(document.activeElement!, "Escape");
  expect(container.querySelector(".ectx-menu")).toBeNull();
  expect(terminal.focus).toHaveBeenCalled();
  expectNoShellMutation();
});

it("closes on Tab back to the terminal instead of moving focus through the page", async () => {
  await render();
  await openMenu();
  const terminal = state.handles.get(73)!;
  terminal.focus.mockClear();
  const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  await act(async () => { container.querySelector(".ectx-menu")!.dispatchEvent(event); });
  expect(event.defaultPrevented).toBe(true);
  expect(container.querySelector(".ectx-menu")).toBeNull();
  expect(terminal.focus).toHaveBeenCalled();
});

it("opens the Appearance submenu from the keyboard and returns to its item", async () => {
  await render();
  await openMenu();
  const trigger = container.querySelector<HTMLButtonElement>("[data-submenu-trigger]")!;
  expect(trigger.textContent).toContain("Appearance");
  expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
  trigger.focus();
  await keydown(trigger, "ArrowRight");
  const submenu = () => container.querySelector<HTMLElement>('[role="menu"][aria-label="Appearance"]');
  expect(submenu()).not.toBeNull();
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement?.textContent).toBe("Carbon");
  await keydown(document.activeElement!, "Escape");
  expect(submenu()).toBeNull();
  expect(container.querySelector(".ectx-menu")).not.toBeNull();
  expect(document.activeElement).toBe(trigger);
  expectNoShellMutation();
});
