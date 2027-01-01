// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScrollNavigationCommand, ScrollNavigationSnapshot } from "../terminal/scrollNavigation";
import type { TerminalStatusSnapshot } from "../terminal/statusBarState";

const mocks = vi.hoisted(() => {
  const composerListeners = new Set<() => void>();
  return {
    composer: { open: false, listeners: composerListeners },
    toggleComposer: vi.fn(),
    askAboutFocusedTerminal: vi.fn(),
    investigateCommand: vi.fn(),
    requestWorkflowStepsCapture: vi.fn(),
    toast: vi.fn(),
    repositorySnapshot: vi.fn(),
    prefs: { aiEnabled: true },
    handles: new Map<number, unknown>(),
    statuses: new Map<number, unknown>(),
    ready: { state: "ready" },
  };
});
vi.mock("../ai/bubbleStore", () => ({
  askAboutFocusedTerminal: mocks.askAboutFocusedTerminal,
  isComposerOpen: () => mocks.composer.open,
  subscribeComposerOpen: (listener: () => void) => { mocks.composer.listeners.add(listener); return () => { mocks.composer.listeners.delete(listener); }; },
  toggleComposer: mocks.toggleComposer,
}));
vi.mock("../terminal/investigateCommand", () => ({ investigateCommand: mocks.investigateCommand }));
vi.mock("../workflows/captureRequest", () => ({ requestWorkflowStepsCapture: mocks.requestWorkflowStepsCapture }));
vi.mock("../toast", () => ({ toast: mocks.toast }));
vi.mock("../git/client", () => ({ repositorySnapshot: mocks.repositorySnapshot }));
vi.mock("../settings/preferences", () => ({ usePrefs: () => mocks.prefs }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => "/work/ledger" }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("../terminal/registry", () => ({
  getSessionHandle: (leafId: number) => mocks.handles.get(leafId) ?? null,
  getSessionStatus: () => mocks.ready,
  subscribeSessionStatus: () => () => {},
}));
vi.mock("../terminal/statusBarState", () => ({
  getTerminalStatus: (leafId: number) => mocks.statuses.get(leafId) ?? null,
  subscribeTerminalStatus: () => () => {},
}));

import { SessionOutline, RECENT_COMMANDS, clockTime } from "./SessionOutline";
import { getSessionOutline, resetSessionOutlineForTests, setSessionOutlineWidth, showSessionOutline, useSessionOutline } from "./outlineStore";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const T0 = new Date(2026, 11, 31, 14, 5).getTime();
const command = (id: number, label: string, patch: Partial<ScrollNavigationCommand> = {}): ScrollNavigationCommand => ({
  id, line: id * 10, label, exitCode: 0, at: T0 + id * 60_000, endLine: id * 10 + 5, outputRows: 5, durationMs: 1_200, command: label, ...patch,
});

function navigation(commands: ScrollNavigationCommand[], tails: Record<number, string> = {}) {
  const snapshot: ScrollNavigationSnapshot = {
    enabled: true, viewportRow: 0, baseRow: 400, rows: 30, atBottom: true, hasNewOutput: false,
    commands, currentCommandId: null, canGoBack: false, notice: null, peek: null,
  };
  return {
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
    jumpCommand: vi.fn(),
    jumpCommandEnd: vi.fn(),
    commandOutput: vi.fn((id: number) => ({ label: commands.find((item) => item.id === id)!.label, output: `output of ${id}`, exitCode: commands.find((item) => item.id === id)!.exitCode, at: 7, truncated: false })),
    commandOutputTail: vi.fn((id: number) => tails[id] ?? ""),
  };
}

function status(patch: Partial<TerminalStatusSnapshot> = {}): TerminalStatusSnapshot {
  return { leafId: 1, scopeKey: "s1", scope: "local", host: null, cwd: "/work/ledger", atPrompt: true, promptRevision: 3,
    command: "", startedAt: null, lastRun: { command: "npm test", exitCode: 1, durationMs: 2_000, at: T0 }, ...patch };
}

const NODE_FAILURE = ["not ok 4 - refuses an overdraft", "# tests 4", "# suites 0", "# pass 3", "# fail 1", "# cancelled 0", "# skipped 0", "# todo 0", "# duration_ms 52.5"].join("\n");

let root: Root;
let host: HTMLDivElement;
let frameWidth = 1200;
let clientWidth: PropertyDescriptor | undefined;
let nav: ReturnType<typeof navigation>;
const focusTerminal = vi.fn();
const exitFocus = vi.fn();
const openSourceControl = vi.fn();

type Props = Partial<ComponentProps<typeof SessionOutline>>;
function Harness(props: Props) {
  return <div className="test-frame">
    <div className="precision-surface-row" />
    <SessionOutline leafId={1} tabTitle="ledger" paneIndex={1} paneCount={1} focusMode={false} viewActive dock="right"
      onExitFocus={exitFocus} onOpenSourceControl={openSourceControl} {...props} />
  </div>;
}

async function render(props: Props = {}) {
  await act(async () => { root.render(<Harness {...props} />); });
  // Git's status read resolves after the effects that start it.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
const outline = () => host.querySelector<HTMLElement>("aside.session-outline")!;
const rows = () => [...host.querySelectorAll<HTMLButtonElement>(".session-outline-command")];
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.trim() === text || item.getAttribute("aria-label") === text);
const key = (target: Element, init: KeyboardEventInit) => act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })); });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("husk.sessionOutline.open", "1");
  resetSessionOutlineForTests();
  frameWidth = 1200;
  clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
  // happy-dom has no layout: only the shared frame reports a width.
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get(this: HTMLElement) { return this.classList.contains("test-frame") ? frameWidth : 0; } });
  mocks.composer.open = false;
  mocks.prefs.aiEnabled = true;
  nav = navigation([
    command(1, "git status --short"),
    command(2, "npm test", { exitCode: 1, outputRows: 30, durationMs: 2_400 }),
  ], { 2: NODE_FAILURE });
  mocks.handles.set(1, { getNavigation: () => nav, focus: focusTerminal });
  mocks.statuses.set(1, status());
  mocks.repositorySnapshot.mockResolvedValue({
    repoRoot: "/work/ledger", branch: "main", detached: false, unborn: false, upstream: null, upstreamGone: false, ahead: 0, behind: 0, hasRemote: false,
    files: [
      { path: "src/transfer.js", index: " ", work: "M", staged: false, unstaged: true, conflicted: false },
      { path: "tests/transfer.test.js", index: "?", work: "?", staged: false, unstaged: true, conflicted: false },
    ],
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  if (clientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
  mocks.handles.clear();
  mocks.statuses.clear();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("Session outline", () => {
  it("shows the pane, its commands with status, time and size, and a tool's own summary under its command", async () => {
    await render({ paneIndex: 2, paneCount: 3 });
    expect(outline().hidden).toBe(false);
    expect(host.querySelector(".session-outline-pane")!.textContent).toBe("ledgerTerminal 2 of 3 · Local · ledger");
    expect(rows().map((row) => row.querySelector(".session-outline-command-label")!.textContent)).toEqual(["git status --short", "npm test"]);
    expect(rows()[0]!.dataset.status).toBe("passed");
    expect(rows()[0]!.querySelector("time")!.textContent).toBe(clockTime(T0 + 60_000));
    expect(rows()[1]!.dataset.status).toBe("failed");
    expect(rows()[1]!.textContent).toContain("exit 1");
    // The latest finished command carries the summary its output printed.
    const insight = host.querySelector(".session-outline-command-item:last-child .session-outline-insight")!;
    expect(insight.textContent).toContain("1 failed · 3 passed");
    expect(insight.getAttribute("title")).toContain("# fail 1");
    expect(nav.commandOutputTail).toHaveBeenCalledWith(2);
    expect(nav.commandOutputTail).not.toHaveBeenCalledWith(1);
  });

  it("shows no summary where the output has none, only the size and duration", async () => {
    nav = navigation([command(1, "ls -la")], { 1: "total 8\ndrwxr-xr-x  4 fixture  staff  128 Dec 31 14:05 ." });
    mocks.handles.set(1, { getNavigation: () => nav, focus: focusTerminal });
    await render();
    expect(host.querySelector(".session-outline-insight")).toBeNull();
    await act(async () => rows()[0]!.click());
    expect(host.querySelector(".session-outline-detail p")!.textContent).toBe("Succeeded · 5 lines · 1.2s");
  });

  it("marks a running command from the pane's own status", async () => {
    nav = navigation([command(1, "npm run dev", { exitCode: null, endLine: null, outputRows: null, durationMs: null })]);
    mocks.handles.set(1, { getNavigation: () => nav, focus: focusTerminal });
    mocks.statuses.set(1, status({ command: "npm run dev", startedAt: T0 }));
    await render();
    expect(rows()[0]!.dataset.status).toBe("running");
    expect(rows()[0]!.textContent).toContain("running");
    mocks.statuses.set(1, status());
    await render({ paneCount: 1 });
    expect(rows()[0]!.dataset.status).toBe("unknown");
  });

  it("finds commands, and shows only the recent ones until asked", async () => {
    nav = navigation(Array.from({ length: RECENT_COMMANDS + 3 }, (_, index) => command(index + 1, index === 0 ? "git log" : `make step-${index}`)));
    mocks.handles.set(1, { getNavigation: () => nav, focus: focusTerminal });
    await render();
    expect(rows()).toHaveLength(RECENT_COMMANDS);
    await act(async () => button("Show 3 earlier commands")!.click());
    expect(rows()).toHaveLength(RECENT_COMMANDS + 3);
    const input = host.querySelector<HTMLInputElement>(".session-outline-search input")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setValue.call(input, "GIT"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(rows().map((row) => row.textContent)).toEqual([expect.stringContaining("git log")]);
    expect(host.querySelector(".session-outline-section-head span")!.textContent).toBe(`1 of ${RECENT_COMMANDS + 3}`);
    // Escape clears the filter first, then returns to the terminal.
    await key(input, { key: "Escape" });
    expect(input.value).toBe("");
    expect(focusTerminal).not.toHaveBeenCalled();
    await key(input, { key: "Escape" });
    expect(focusTerminal).toHaveBeenCalledOnce();
  });

  it("jumps through the existing navigation: a row to its start, Shift+Enter or Output end to its end", async () => {
    await render();
    await act(async () => rows()[0]!.click());
    expect(nav.jumpCommand).toHaveBeenCalledWith(1);
    await key(rows()[1]!, { key: "Enter", shiftKey: true });
    expect(nav.jumpCommandEnd).toHaveBeenCalledWith(2);
    await act(async () => button("Output end")!.click());
    expect(nav.jumpCommandEnd).toHaveBeenCalledTimes(2);
    await act(async () => button("Output start")!.click());
    expect(nav.jumpCommand).toHaveBeenLastCalledWith(2);
  });

  it("moves between commands with the arrow keys and returns to the terminal with Escape", async () => {
    await render();
    const [first, second] = rows();
    expect(first!.tabIndex).toBe(-1);
    expect(second!.tabIndex).toBe(0);
    second!.focus();
    await key(second!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(rows()[0]);
    await key(rows()[0]!, { key: "End" });
    expect(document.activeElement).toBe(rows()[1]);
    await key(rows()[1]!, { key: "Escape" });
    expect(focusTerminal).toHaveBeenCalledOnce();
  });

  it("asks Glyph only when asked, through the review-first attachment path", async () => {
    await render();
    expect(mocks.investigateCommand).not.toHaveBeenCalled();
    expect(mocks.askAboutFocusedTerminal).not.toHaveBeenCalled();
    // The failed command's insight offers Investigate with the drafted question.
    await act(async () => host.querySelector<HTMLButtonElement>(".session-outline-insight .session-outline-ask")!.click());
    expect(mocks.investigateCommand).toHaveBeenLastCalledWith({ command: "npm test", output: "output of 2", exitCode: 1, at: 7 }, undefined);
    // A successful command attaches its output with no question drafted.
    await act(async () => rows()[0]!.click());
    await act(async () => button("Ask Glyph")!.click());
    expect(mocks.investigateCommand).toHaveBeenLastCalledWith({ command: "git status --short", output: "output of 1", exitCode: 0, at: 7 }, null);
    // Ask about the pane focuses that pane's terminal first.
    await act(async () => button("Ask Glyph about ledger")!.click());
    expect(focusTerminal).toHaveBeenCalled();
    expect(mocks.askAboutFocusedTerminal).toHaveBeenCalledOnce();
  });

  it("offers no Ask Glyph controls while AI is off", async () => {
    mocks.prefs.aiEnabled = false;
    await render();
    await act(async () => rows()[1]!.click());
    expect(host.querySelector(".session-outline-ask")).toBeNull();
    expect(button("Ask Glyph about ledger")).toBeUndefined();
    expect(button("Output start")).toBeDefined();
  });

  it("lists changed files from Git for the pane's local folder, apart from any command", async () => {
    await render();
    expect(mocks.repositorySnapshot).toHaveBeenCalledWith("/work/ledger");
    const files = [...host.querySelectorAll(".session-outline-files li")].map((item) => item.textContent);
    expect(files).toEqual(["transfer.jssrcM", "transfer.test.jstestsU"]);
    expect(host.querySelector(".session-outline-commands")!.textContent).not.toContain("transfer");
    expect(host.textContent).toContain("main · 2 changes");
    const opened = vi.fn();
    window.addEventListener("husk:open-ai-file", opened);
    await act(async () => host.querySelector<HTMLButtonElement>("button.session-outline-file")!.click());
    window.removeEventListener("husk:open-ai-file", opened);
    expect((opened.mock.calls[0]![0] as CustomEvent).detail).toEqual({ path: "/work/ledger/src/transfer.js" });
    await act(async () => button("Open Source Control")!.click());
    expect(openSourceControl).toHaveBeenCalledOnce();
  });

  it("reads no files for a remote shell or one whose location is unverified", async () => {
    mocks.statuses.set(1, status({ scope: "remote", host: "build-west", cwd: "/srv/app" }));
    await render();
    expect(mocks.repositorySnapshot).not.toHaveBeenCalled();
    expect(host.querySelector(".session-outline-pane")!.textContent).toContain("Remote · build-west");
    expect(host.textContent).toContain("Not read on a remote shell");
    mocks.statuses.set(1, status({ scope: "unknown" }));
    await render({ paneCount: 1 });
    expect(mocks.repositorySnapshot).not.toHaveBeenCalled();
  });

  it("is hidden in Focus Mode, and a request to show it ends Focus Mode", async () => {
    await render({ focusMode: true });
    expect(outline().hidden).toBe(true);
    expect(getSessionOutline().placement).toBe("focus");
    expect(mocks.repositorySnapshot).not.toHaveBeenCalled();
    await act(async () => showSessionOutline());
    expect(exitFocus).toHaveBeenCalledOnce();
  });

  it("yields the right column to a right-docked Ask Glyph chat, and takes it back when asked", async () => {
    mocks.composer.open = true;
    await render();
    expect(outline().hidden).toBe(true);
    expect(getSessionOutline().placement).toBe("yield");
    await act(async () => showSessionOutline());
    expect(mocks.toggleComposer).toHaveBeenCalledOnce();
  });

  it("stands beside a left-docked chat, and does not close it", async () => {
    mocks.composer.open = true;
    await render({ dock: "left" });
    expect(outline().hidden).toBe(false);
    await act(async () => showSessionOutline());
    expect(mocks.toggleComposer).not.toHaveBeenCalled();
  });

  it("gives up its own width before the terminal's, and never resizes past the room there is", async () => {
    frameWidth = 760;
    await render();
    // 760 less the terminal's 480 leaves 280 of the saved 288.
    expect(outline().hidden).toBe(false);
    expect(outline().style.width).toBe("280px");
    const seam = host.querySelector<HTMLElement>('[role="separator"]')!;
    expect(seam.getAttribute("aria-valuemax")).toBe("280");
    await key(seam, { key: "ArrowLeft" });
    expect(getSessionOutline().width).toBe(280);
    await key(seam, { key: "End" });
    expect(getSessionOutline().width).toBe(280);
    await key(seam, { key: "Home" });
    expect(outline().style.width).toBe("240px");
  });

  it("caps a drag at the room there is and saves the width only when the drag ends", async () => {
    frameWidth = 760;
    await render();
    const seam = host.querySelector<HTMLElement>('[role="separator"]')!;
    const pointer = (type: string, clientX: number) => act(async () => {
      seam.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 7, clientX }));
    });
    await pointer("pointerdown", 500);
    await pointer("pointermove", 380);
    expect(outline().style.width).toBe("280px");
    expect(localStorage.getItem("husk.sessionOutline.width")).toBeNull();
    await pointer("pointermove", 520);
    expect(outline().style.width).toBe("260px");
    await pointer("pointerup", 520);
    expect(localStorage.getItem("husk.sessionOutline.width")).toBe("260");
  });

  it("steps aside when the terminal would lose its minimum width, and says why when asked", async () => {
    frameWidth = 700;
    await render();
    expect(outline().hidden).toBe(true);
    expect(getSessionOutline().placement).toBe("narrow");
    await act(async () => showSessionOutline());
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "No room for the session outline" }));
  });

  it("opened by a request that mounts it, as the workspace does, says no room only when there is none", async () => {
    localStorage.setItem("husk.sessionOutline.open", "0");
    resetSessionOutlineForTests();
    // WorkspacePanels renders the outline only while it is open, so the
    // request arrives with a frame that is not measured yet.
    function Gated() { return useSessionOutline().open ? <Harness /> : null; }
    await act(async () => root.render(<Gated />));
    await act(async () => showSessionOutline());
    expect(outline().hidden).toBe(false);
    expect(mocks.toast).not.toHaveBeenCalled();

    await act(async () => root.render(null));
    localStorage.setItem("husk.sessionOutline.open", "0");
    resetSessionOutlineForTests();
    frameWidth = 700;
    await act(async () => root.render(<Gated />));
    await act(async () => showSessionOutline());
    expect(outline().hidden).toBe(true);
    expect(mocks.toast).toHaveBeenCalledOnce();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "No room for the session outline" }));
  });

  it("resizes from its inner edge by keyboard, saving the width", async () => {
    await render();
    const seam = host.querySelector<HTMLElement>('[role="separator"]')!;
    expect(seam.getAttribute("aria-valuenow")).toBe("288");
    await key(seam, { key: "ArrowLeft" });
    expect(getSessionOutline().width).toBe(304);
    await key(seam, { key: "ArrowRight", shiftKey: true });
    expect(getSessionOutline().width).toBe(240);
    await key(seam, { key: "End" });
    expect(outline().style.width).toBe("420px");
    expect(localStorage.getItem("husk.sessionOutline.width")).toBe("420");
    await key(seam, { key: "Enter" });
    expect(getSessionOutline().width).toBe(288);
    await act(async () => setSessionOutlineWidth(5_000));
    expect(seam.getAttribute("aria-valuenow")).toBe("420");
  });

  it("offers the observed successful commands for reviewed workflow capture", async () => {
    await render();
    // Notifications rise above this button rather than cover it (ToastContainer).
    expect(host.querySelector(".session-outline-foot")!.hasAttribute("data-keep-clear")).toBe(true);
    await act(async () => host.querySelector<HTMLButtonElement>(".session-outline-workflow")!.click());
    // The failed command is never a step.
    expect(mocks.requestWorkflowStepsCapture).toHaveBeenCalledWith(["git status --short"], "terminal-history");
  });

  it("closes from its header and returns to the terminal", async () => {
    await render();
    await act(async () => button("Hide session outline")!.click());
    expect(getSessionOutline().open).toBe(false);
    expect(focusTerminal).toHaveBeenCalledOnce();
  });
});

it("keeps entries slate, the AI entry mint, and outcomes in the status inks beside their shapes and words", () => {
  const css = readFileSync(resolve("src/outline/SessionOutline.css"), "utf8");
  expect(css).toMatch(/\.session-outline-pane-icon \{[^}]*color: var\(--glyph-icon-neutral/);
  expect(css).toContain(".session-outline-glyph { flex: none; color: var(--glyph-hue-glyph");
  expect(css).toContain(".session-outline-branch { color: var(--glyph-hue-scm");
  expect(css).toMatch(/\.session-outline-status \{[^}]*color: var\(--glyph-status-success/);
  expect(css).toContain('.session-outline-command[data-status="failed"] .session-outline-status { color: var(--glyph-status-danger');
  expect(css).toContain(".session-outline-exit { color: var(--glyph-status-danger");
  // Git letters from the sidebars' tokens, so every appearance agrees.
  expect(css).toContain('.session-outline-file-code[data-code="M"] { color: var(--glyph-git-modified); }');
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  // The Ask actions are quiet buttons with the mint mark, not accent-tinted ones.
  expect(css).not.toMatch(/\.session-outline-ask \{[^}]*--glyph-accent/);
  expect(css).not.toMatch(/font-size: (?:11\.5|12\.5|14)px|font-weight: 5[69]0/);
});
