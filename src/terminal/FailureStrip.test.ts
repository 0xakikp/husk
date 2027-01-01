// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PromptReadiness } from "./promptDraft";

const fixtures = vi.hoisted(() => ({
  leafId: 10,
  prompt: { ready: true } as PromptReadiness,
  scope: { token: "session-1", ptyId: 11, cwd: "/project", isRemote: false, host: null },
  focus: vi.fn(),
  screen: null as HTMLElement | null,
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
// The fixture folder is not in a repository; Git itself is never run.
vi.mock("../guard/repositoryRead", () => ({ readRepositoryState: async () => ({ kind: "none" }) }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
vi.mock("../ai/bubbleStore", () => ({ openComposer: vi.fn() }));
vi.mock("../ai/terminalContext", () => ({ setPendingRunAttachment: vi.fn() }));
vi.mock("../ai/terminalTarget", () => ({ captureTerminalTarget: () => ({ ...fixtures.scope }) }));
vi.mock("../ai/screenAssist", () => ({ parseScreenObject: JSON.parse }));
vi.mock("./registry", () => ({
  getActiveTerminalLeafId: () => fixtures.leafId,
  getSessionHandle: () => ({
    getPtyId: () => fixtures.scope.ptyId,
    getStagingScope: () => ({ ...fixtures.scope }),
    getPromptReadiness: () => fixtures.prompt,
    getScreenElement: () => fixtures.screen,
    focus: fixtures.focus,
  }),
}));
// The real Retry, which one test makes report "staged" (retryFailure.test.ts
// covers when Production Guard stages).
vi.mock("./retryFailure", async (importOriginal) => {
  const real = await importOriginal<typeof import("./retryFailure")>();
  return { ...real, retryFailure: vi.fn(real.retryFailure) };
});
import { invoke } from "@tauri-apps/api/core";
import { retryFailure } from "./retryFailure";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "../toast";
import { clearFailure, collapseFailure, getFailure, recordFailure } from "./failureStore";
import { FailureStrip, layoutFor, measurePlace, roomFor, visibleCommand } from "./FailureStrip";

// As committed: a Windows checkout may turn LF into CRLF.
const css = readFileSync(resolve("src/terminal/FailureStrip.css"), "utf8").replace(/\r\n/g, "\n");
const rule = (selector: string) => {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
};

let root: Root;
let container: HTMLDivElement;
function fail(command = "pnpm test", output = "test failed") {
  recordFailure(10, { command, output, exitCode: 1, cwd: "/project", terminalScope: fixtures.scope });
  return getFailure(10)!.record;
}
async function render() { await act(async () => root.render(createElement(FailureStrip, { leafId: 10 }))); }
function retryButton() { return container.querySelector<HTMLButtonElement>('button[aria-label="Retry"], button[aria-label="Retrying"]')!; }
function note() { return container.querySelector<HTMLElement>(".failure-note")!; }
function rect(left: number, top: number, width: number, height: number) {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.assign(fixtures, { leafId: 10, prompt: { ready: true }, scope: { token: "session-1", ptyId: 11, cwd: "/project", isRemote: false, host: null }, screen: null });
  vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
  vi.mocked(toast).mockReset();
  fixtures.focus.mockReset();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); clearFailure(10); container.remove(); vi.restoreAllMocks(); });

it("shows a failure without executing it and retries once only on a click", async () => {
  fail(); await render();
  expect(invoke).not.toHaveBeenCalled();
  await act(async () => retryButton().click());
  expect(invoke).toHaveBeenCalledExactlyOnceWith("pty_write", { id: 11, data: "pnpm test\r" });
  expect(container.textContent).toBe("");
  // It ran: nothing to say.
  expect(toast).not.toHaveBeenCalled();
});

it("says so when Production Guard leaves the retried command at the prompt", async () => {
  fail(); await render();
  vi.mocked(retryFailure).mockResolvedValueOnce("staged");
  await act(async () => retryButton().click());
  expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: "Typed at the prompt, not run", variant: "info" }));
});

it.each([
  "The terminal already has visible input. Clear or submit it first.",
  "Husk cannot verify an empty shell prompt. Return to a fresh prompt.",
  "The terminal is busy or its shell prompt is not ready.",
])("shows the actual prompt block without clearing the failure: %s", async (reason) => {
  const record = fail(); fixtures.prompt = { ready: false, reason }; await render();
  await act(async () => retryButton().click());
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not retry command", message: reason }));
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
  expect(retryButton().disabled).toBe(false);
});

it("keeps the note and disables duplicate clicks while the native write is pending", async () => {
  const record = fail();
  let resolveWrite!: (value: unknown) => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise((resolve) => { resolveWrite = resolve; }));
  await render();
  await act(async () => { const button = retryButton(); button.click(); button.click(); });
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(getFailure(10)?.record).toBe(record);
  expect(retryButton().disabled).toBe(true);
  expect(retryButton().getAttribute("aria-label")).toBe("Retrying");
  await act(async () => resolveWrite(undefined));
  expect(container.textContent).toBe("");
});

it("reports rejected native writes and keeps Retry available", async () => {
  const record = fail(); await render();
  vi.mocked(invoke).mockRejectedValueOnce("PTY is disconnected");
  await act(async () => retryButton().click());
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: "PTY is disconnected", variant: "error" }));
  expect(getFailure(10)?.record).toBe(record);
  expect(retryButton().disabled).toBe(false);
  await act(async () => retryButton().click());
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("keeps a newer failure visible when the previous submission completes", async () => {
  fail();
  let resolveWrite!: (value: unknown) => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise((resolve) => { resolveWrite = resolve; }));
  await render(); await act(async () => retryButton().click());
  await act(async () => { fail("pnpm build"); resolveWrite(undefined); });
  expect(container.textContent).toContain("pnpm build");
  expect(retryButton().disabled).toBe(false);
});

it("Investigate stages the failure in Ask Glyph for review and sends nothing", async () => {
  const { openComposer } = await import("../ai/bubbleStore");
  const { setPendingRunAttachment } = await import("../ai/terminalContext");
  fail("pnpm build"); await render();
  const labels = [...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent);
  expect(labels).toEqual(["Show the full command", "Investigate", "Retry", "Copy command and output", "Dismiss"]);
  await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Investigate")!.click());
  expect(setPendingRunAttachment).toHaveBeenCalledWith(expect.objectContaining({ command: "pnpm build", output: "test failed", exitCode: 1 }));
  expect(openComposer).toHaveBeenCalledWith(expect.stringMatching(/investigate this command failure/i));
  expect(invoke).not.toHaveBeenCalled();
});

it("copies the command and its output only when asked", async () => {
  fail("cargo build", "error[E0425]: cannot find value"); await render();
  expect(writeText).not.toHaveBeenCalled();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Copy command and output"]')!.click());
  expect(writeText).toHaveBeenCalledWith("$ cargo build\nerror[E0425]: cannot find value");
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Command and output copied" }));
});

it("names the failure first, then the exit code, then the command in monospace", async () => {
  fail("cargo test --offline"); await render();
  const summary = container.querySelector(".failure-note__summary")!;
  expect([...summary.children].map((child) => child.className)).toEqual([
    "failure-note__title", "failure-note__exit", "failure-note__kind", "failure-note__command",
  ]);
  expect(summary.querySelector(".failure-note__title")?.textContent).toBe("Command failed");
  expect(summary.querySelector(".failure-note__exit")?.textContent).toBe("exit 1");
  expect(container.querySelector(".failure-note__command code")?.textContent).toBe("cargo test --offline");
  expect(note().getAttribute("role")).toBe("status");
  expect(note().getAttribute("aria-label")).toBe("Command failed, exit 1: cargo test --offline");
  expect(note().className).not.toMatch(/font-mono|red-/);
});

it("floats from a zero-height anchor, so it never takes the terminal's space", async () => {
  fail(); await render();
  expect(note().parentElement?.className).toBe("failure-anchor");
  expect(rule(".failure-anchor")).toMatch(/height: 0;/);
  expect(rule(".failure-anchor")).toMatch(/position: relative;/);
  expect(rule(".failure-note")).toMatch(/position: absolute;/);
  expect(rule(".failure-note")).toMatch(/right: var\(--failure-right/);
  expect(rule(".failure-note")).toMatch(/bottom: var\(--failure-bottom/);
  // The collapsed pill lives in the same anchor.
  await act(async () => collapseFailure(10));
  expect(container.querySelector(".failure-note--collapsed")?.parentElement?.className).toBe("failure-anchor");
});

it("uses the CORE raised material and tokens, with red only as the accent rule", () => {
  expect(rule(".failure-note")).toContain("background: var(--glyph-capsule");
  expect(rule(".failure-note")).toContain("box-shadow: var(--glyph-capsule-edge");
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  expect(css.match(/var\(--destructive\)/g)).toHaveLength(1);
  // The rule marks the label row (and the pill), never the whole unfolded note.
  expect(css).toMatch(/\n\.failure-note__summary::before,\n\.failure-note--collapsed::before \{[^}]*var\(--destructive\)/);
  expect(css).not.toMatch(/\n\.failure-note::before/);
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*animation: none; transition: none;/);
});

it("keeps the exit code quiet interface text and the command a monospace chip", () => {
  // Seen natively: two monospace runs side by side read as one string.
  expect(rule(".failure-note__exit")).not.toMatch(/font-family|glyph-literal|font-mono/);
  expect(rule(".failure-note__command code")).toContain("font-family: var(--glyph-literal");
  expect(rule(".failure-note__command")).toMatch(/background: color-mix\(in srgb, var\(--glyph-text[^;]*\) 6%, transparent\);/);
});

it("wraps the summary and stacks a narrow pane's note instead of overlapping", () => {
  // Seen natively: in a docked-chat or split pane the label ran under Investigate.
  expect(rule(".failure-note__summary")).toContain("flex-wrap: wrap;");
  const narrow = css.indexOf('\n.failure-note[data-room="narrow"] {');
  expect(narrow).toBeGreaterThan(css.indexOf('\n.failure-note[data-layout="two-line"] {'));
  expect(rule('.failure-note[data-room="narrow"]')).toContain('grid-template-areas: "summary" "line" "full" "actions";');
  expect(rule('.failure-note[data-room="narrow"]')).toContain("grid-template-columns: minmax(0, 1fr);");
});

it("gives a narrow pane's command a full row of its own", async () => {
  const screen = document.createElement("div");
  fixtures.screen = screen;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this === screen) return rect(520, 80, 260, 300);
    if (this.classList.contains("failure-anchor")) return rect(0, 420, 1000, 0);
    return rect(0, 0, 0, 0);
  });
  fail("ls"); await render();
  expect(note().getAttribute("data-room")).toBe("narrow");
  expect(note().getAttribute("data-layout")).toBe("two-line");
  expect(note().querySelector(".failure-note__line .failure-note__command")).not.toBeNull();
  expect(note().querySelector(".failure-note__summary .failure-note__command")).toBeNull();
});

it("measures the failed pane's bottom-right corner relative to its anchor", () => {
  // Anchor below a pane whose screen ends 30 px above it and 40 px before its right edge.
  expect(measurePlace(rect(0, 600, 1000, 0), rect(100, 100, 860, 470))).toEqual({ right: 48, bottom: 38, room: 844 });
  // A pane flush with the anchor still keeps the inset.
  expect(measurePlace(rect(0, 600, 1000, 0), rect(0, 0, 1000, 600))).toEqual({ right: 8, bottom: 8, room: 984 });
  expect(measurePlace(rect(0, 600, 1000, 0), null)).toBeNull();
  expect(measurePlace(rect(0, 600, 1000, 0), rect(0, 0, 0, 0))).toBeNull();
});

it("keeps clear of Ask Glyph drawn over the pane, and waits while it hides the pane", () => {
  const anchor = rect(0, 600, 1000, 0);
  const screen = rect(0, 0, 1000, 600);
  // The narrow-workspace dock over the pane's right side: the note moves left of it.
  expect(measurePlace(anchor, screen, [rect(640, 0, 360, 600)])).toEqual({ right: 368, bottom: 8, room: 624 });
  // Docked left over the pane: the note stays right, in the room that is left.
  expect(measurePlace(anchor, screen, [rect(0, 0, 360, 600)])).toEqual({ right: 8, bottom: 8, room: 624 });
  // The full overlay hides the pane: nothing may be drawn over its composer.
  expect(measurePlace(anchor, screen, [rect(0, 0, 1000, 600)])).toEqual({ right: 8, bottom: 8, room: 0, covered: true });
  // Too little pane left beside it is the same.
  expect(measurePlace(anchor, screen, [rect(200, 0, 800, 600)])?.covered).toBe(true);
  // A dock beside the pane, or above its bottom edge, changes nothing.
  expect(measurePlace(anchor, rect(0, 0, 640, 600), [rect(640, 0, 360, 600)])).toEqual({ right: 368, bottom: 8, room: 624 });
  expect(measurePlace(anchor, screen, [rect(640, 0, 360, 300)])).toEqual({ right: 8, bottom: 8, room: 984 });
});

it("draws nothing over Ask Glyph's overlay and keeps the failure for when the pane returns", async () => {
  const screen = document.createElement("div");
  fixtures.screen = screen;
  let dockBox = rect(0, 0, 1000, 600);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this === screen) return rect(0, 0, 1000, 600);
    if (this.classList.contains("failure-anchor")) return rect(0, 600, 1000, 0);
    if (this.classList.contains("composer-dock-side")) return dockBox;
    return rect(0, 0, 0, 0);
  });
  // The workspace's nesting: the row sits in the Session outline's frame.
  const layer = () => createElement("div", null,
    createElement("div", { className: "session-outline-frame" },
      createElement("div", { className: "precision-surface-row" }, createElement("div", { className: "composer-dock-side composer-dock-overlay" }))),
    createElement(FailureStrip, { leafId: 10 }));
  const record = fail();
  await act(async () => root.render(layer()));
  expect(note()).toBeNull();
  expect(container.querySelector(".failure-anchor")?.getAttribute("data-covered")).toBe("true");
  expect(getFailure(10)?.record).toBe(record);
  // The narrow dock leaves the pane's left part: the note sits there instead.
  dockBox = rect(640, 0, 360, 600);
  await act(async () => { root.unmount(); root = createRoot(container); root.render(layer()); });
  expect(note()).not.toBeNull();
  expect(container.querySelector<HTMLElement>(".failure-anchor")!.style.getPropertyValue("--failure-right")).toBe("368px");
});

it("follows the failed pane: the note's corner and width come from its screen", async () => {
  const screen = document.createElement("div");
  fixtures.screen = screen;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this === screen) return rect(500, 80, 400, 300);
    if (this.classList.contains("failure-anchor")) return rect(0, 420, 1000, 0);
    return rect(0, 0, 0, 0);
  });
  fail(); await render();
  const anchor = container.querySelector<HTMLElement>(".failure-anchor")!;
  expect(anchor.style.getPropertyValue("--failure-right")).toBe("108px");
  expect(anchor.style.getPropertyValue("--failure-bottom")).toBe("48px");
  expect(anchor.style.getPropertyValue("--failure-room")).toBe("384px");
  expect(note().getAttribute("data-room")).toBe("compact");
});

it("uses one line while the command fits and gives a long command its own line", async () => {
  expect(roomFor(640)).toBe("wide"); expect(roomFor(400)).toBe("compact"); expect(roomFor(300)).toBe("narrow");
  expect(layoutFor("pnpm test", 640)).toBe("single");
  expect(layoutFor("x".repeat(34), 640)).toBe("single");
  expect(layoutFor("x".repeat(35), 640)).toBe("two-line");
  expect(layoutFor("pnpm test", 300)).toBe("two-line");
  // Wider than the note's own maximum changes nothing.
  expect(layoutFor("x".repeat(35), 1600)).toBe("two-line");
  // The hints beside it take their own room.
  expect(layoutFor("x".repeat(21), 640, "Test failure")).toBe("single");
  expect(layoutFor("x".repeat(22), 640, "Test failure")).toBe("two-line");
  // A test failure's hint leaves this one too little room for one line.
  fail("pnpm vitest run src/app.test.ts"); await render();
  expect(note().getAttribute("data-layout")).toBe("two-line");
  const long = "docker compose -f infra/compose.yaml run --rm migrate --target 2026_12_25_add_index";
  await act(async () => fail(long));
  expect(note().getAttribute("data-layout")).toBe("two-line");
  expect(container.querySelector(".failure-note__summary .failure-note__command")).toBeNull();
  expect(container.querySelector(".failure-note__line .failure-note__command code")?.textContent).toBe(long);
});

it("unfolds the complete command on request, and folds it for the next failure", async () => {
  fail("printf '%s\\n' one two |\n  xargs -n1 false"); await render();
  const toggle = container.querySelector<HTMLButtonElement>(".failure-note__command")!;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector(".failure-note__full")).toBeNull();
  expect(toggle.querySelector("code")?.textContent).toBe("printf '%s\\n' one two | xargs -n1 false");
  await act(async () => toggle.click());
  const full = container.querySelector<HTMLElement>("pre.failure-note__full")!;
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(toggle.getAttribute("aria-controls")).toBe(full.id);
  expect(full.textContent).toBe("printf '%s\\n' one two |\n  xargs -n1 false");
  expect(note().getAttribute("data-expanded")).toBe("true");
  await act(async () => fail("pnpm lint"));
  expect(container.querySelector(".failure-note__full")).toBeNull();
  expect(container.querySelector(".failure-note__command")?.getAttribute("aria-expanded")).toBe("false");
});

it("arrives again for a repeated failure, even within the same millisecond", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_766_000_000_000);
  fail("pnpm lint"); await render();
  const first = note();
  await act(async () => { first.querySelector<HTMLButtonElement>(".failure-note__command")!.click(); });
  await act(async () => fail("pnpm lint"));
  // A new element replays the entry; the unfolded command folds again.
  expect(note()).not.toBe(first);
  expect(container.querySelectorAll(".failure-note")).toHaveLength(1);
  expect(container.querySelector(".failure-note__full")).toBeNull();
});

it("shows hidden and direction-changing characters as markers, never as formatting", async () => {
  expect(visibleCommand("rm -rf ./build\u202e/ fdr\u200b")).toBe("rm -rf ./build\ufffd/ fdr\ufffd");
  expect(visibleCommand("echo a\u0007b\u2066c")).toBe("echo a\ufffdb\ufffdc");
  expect(visibleCommand("a\n  b")).toBe("a b");
  expect(visibleCommand("a\n  b", true)).toBe("a\n  b");
  fail("ls\u202etxt.exe"); await render();
  expect(container.querySelector(".failure-note__command code")?.textContent).toBe("ls\ufffdtxt.exe");
  expect(retryButton().title).toBe("Run again: ls\ufffdtxt.exe");
  expect(note().getAttribute("aria-label")).toContain("ls\ufffdtxt.exe");
});

it("never takes keyboard focus: it appears without focus, and pointer presses keep the terminal's", async () => {
  const outside = document.createElement("textarea"); document.body.append(outside); outside.focus();
  fail(); await render();
  expect(document.activeElement).toBe(outside);
  for (const button of container.querySelectorAll("button")) {
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    button.dispatchEvent(press);
    expect(press.defaultPrevented, button.getAttribute("aria-label") ?? "").toBe(true);
  }
  await act(async () => collapseFailure(10));
  const pill = container.querySelector<HTMLButtonElement>(".failure-note--collapsed")!;
  const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  pill.dispatchEvent(press);
  expect(press.defaultPrevented).toBe(true);
  outside.remove();
});

it("shows one note per pane: a repeated failure replaces it rather than stacking", async () => {
  fail("pnpm test"); await render();
  await act(async () => fail("pnpm test"));
  await act(async () => fail("pnpm build"));
  expect(container.querySelectorAll(".failure-note")).toHaveLength(1);
  expect(container.querySelector(".failure-note__command code")?.textContent).toBe("pnpm build");
});

it("collapses to a pill that names the failure and expands on click", async () => {
  fail(); await render();
  await act(async () => collapseFailure(10));
  const pill = container.querySelector<HTMLButtonElement>(".failure-note--collapsed")!;
  expect(pill.getAttribute("aria-label")).toBe("Command failed, exit 1: pnpm test. Show the notification");
  expect(pill.textContent).toBe("Command failedexit 1");
  await act(async () => pill.click());
  expect(container.querySelector(".failure-note--collapsed")).toBeNull();
  expect(container.querySelector('[role="status"]')).not.toBeNull();
});

it("dismisses after its exit transition and returns focus to the terminal", async () => {
  vi.useFakeTimers();
  try {
    fail(); await render();
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Dismiss"]')!.click());
    expect(note().getAttribute("data-leaving")).toBe("true");
    expect(getFailure(10)).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(getFailure(10)).toBeNull();
    expect(fixtures.focus).toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it("dismisses at once with reduced motion", async () => {
  vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
    matches: query.includes("prefers-reduced-motion"), media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  }) as MediaQueryList);
  fail(); await render();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Dismiss"]')!.click());
  expect(getFailure(10)).toBeNull();
  expect(container.querySelector('[data-leaving="true"]')).toBeNull();
  expect(fixtures.focus).toHaveBeenCalled();
});

it("dismisses at once with Animations off in Glyph's settings", async () => {
  document.documentElement.dataset.motion = "off";
  try {
    fail(); await render();
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Dismiss"]')!.click());
    expect(getFailure(10)).toBeNull();
    expect(fixtures.focus).toHaveBeenCalled();
  } finally { delete document.documentElement.dataset.motion; }
});
