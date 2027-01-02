// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const fixtures = vi.hoisted(() => ({ enabled: true, events: [] as TimelineEvent[] }));
vi.mock("./settings/preferences", () => ({ usePrefs: () => ({ aiEnabled: fixtures.enabled, fontFamily: "system" }) }));
vi.mock("./ai/screenAssist", () => ({ requestScreenAssist: vi.fn(), parseScreenObject: (response: string) => JSON.parse(response) }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("./timeline/store", () => ({ queryTimeline: vi.fn(async () => fixtures.events) }));
vi.mock("./workflows/savedCommandCapture", () => ({ captureSavedCommand: vi.fn() }));
import { captureSavedCommand } from "./workflows/savedCommandCapture";
import { requestScreenAssist } from "./ai/screenAssist";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { TerminalHistoryPanel } from "./TerminalHistory";
import { EXACT_TIMELINE_COMMAND_FORMAT } from "./timeline/commandMetadata";
import type { TimelineEvent } from "./timeline/store";
import type { HistoryRecallRow } from "./ai/historyRecall";

let root: Root;
let container: HTMLDivElement;
const select = vi.fn();
const close = vi.fn();
const rows: HistoryRecallRow[] = [
  { command: "git status", timestamp: 1700000000, source: "Local shell history" },
  { command: "ssh -L 5432:localhost:5432 db", timestamp: null, source: "Local shell history" },
  { command: "export TOKEN=do-not-transmit-this", timestamp: null, source: "Local shell history" },
];
let entries: string[];
async function render(terminalId = 1, nextEntries = entries, nextRows = rows): Promise<void> {
  await act(async () => root.render(createElement(TerminalHistoryPanel, { entries: nextEntries, rows: nextRows, terminalId, loading: false, onSelect: select, onClose: close })));
}
async function click(text: string): Promise<void> {
  const button = [...container.querySelectorAll("button")].find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent) === text);
  expect(button).toBeDefined(); await act(async () => button!.click());
}
async function query(text: string): Promise<void> {
  const input = container.querySelector<HTMLInputElement>(".term-hist-input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function startRecall(): Promise<void> { await render(); await click("Ask AI"); await query("forward Postgres"); }
function deferred<T = string>() {
  let resolve!: (result: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); fixtures.enabled = true; fixtures.events = [];
  select.mockReset(); close.mockReset(); vi.mocked(writeText).mockReset().mockResolvedValue();
  vi.mocked(captureSavedCommand).mockReset().mockReturnValue(true);
  entries = rows.map((row) => row.command);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

it("preserves default local fuzzy search without contacting AI", async () => {
  await render(); await query("git");
  expect(container.querySelectorAll(".term-hist-item")).toHaveLength(1);
  expect(requestScreenAssist).not.toHaveBeenCalled();
  await act(async () => container.querySelector<HTMLButtonElement>(".term-hist-item")!.click());
  expect(select).toHaveBeenCalledWith("git status");
  expect(container.querySelector(".search-dialog-footer")?.textContent).toContain("Stage");
});

it("exposes a named dialog with a working close control", async () => {
  await render();
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog?.getAttribute("aria-label")).toBe("Command history");
  expect(dialog?.getAttribute("aria-modal")).toBe("true");
  expect((dialog as HTMLElement).style.fontFamily).toBe("");
  expect((dialog as HTMLElement).style.getPropertyValue("--history-command-font")).not.toBe("");
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Close command history"]')!.click());
  expect(close).toHaveBeenCalledOnce();
  expect(select).not.toHaveBeenCalled();
});

it("places Recall's input, results and footer in one dialog and preserves typing when its padding is clicked", async () => {
  await render();
  const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
  const field = dialog.querySelector<HTMLElement>(":scope > .search-dialog-header")!;
  const results = dialog.querySelector<HTMLElement>(":scope > .search-dialog-body")!;
  const footer = dialog.querySelector<HTMLElement>(":scope > .search-dialog-footer")!;
  expect([...dialog.children]).toEqual([field, results, footer]);
  expect(results.classList.contains("glyph-scroll-region")).toBe(true);
  expect(field.contains(historyInput())).toBe(true);
  for (const selector of ['[aria-label="History order"]', '[role="listbox"]']) {
    expect(results.querySelector(selector)).not.toBeNull();
  }
  historyInput().focus();
  const down = new MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true });
  await act(async () => { dialog.dispatchEvent(down); dialog.click(); });
  expect(down.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(historyInput());
  expect(close).not.toHaveBeenCalled();
  expect(select).not.toHaveBeenCalled();
  expect(requestScreenAssist).not.toHaveBeenCalled();
});

it("keeps tab focus inside history without tabbing through every result", async () => {
  await render();
  const field = historyInput();
  const save = [...container.querySelectorAll("button")].find((button) => button.textContent === "Save command…")!;
  expect(historyItem().tabIndex).toBe(-1);
  await act(async () => {
    field.focus();
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
  });
  expect(document.activeElement).toBe(save);
  await act(async () => save.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
  expect(document.activeElement).toBe(field);
});

it("moves selection with the pointer without undoing keyboard navigation under a stationary pointer", async () => {
  await render();
  const hover = () => historyItem(0).dispatchEvent(new MouseEvent("mousemove", { clientX: 20, clientY: 20, bubbles: true }));
  await act(async () => { hover(); });
  await act(async () => historyInput().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  expect(historyItem(1).getAttribute("aria-selected")).toBe("true");
  await act(async () => { hover(); });
  expect(historyItem(1).getAttribute("aria-selected")).toBe("true");
  await act(async () => historyItem(0).dispatchEvent(new MouseEvent("mousemove", { clientX: 21, clientY: 20, bubbles: true })));
  expect(historyItem(0).getAttribute("aria-selected")).toBe("true");
  expect(select).not.toHaveBeenCalled();
});

it("does not stage a command or close history while an IME composition is active", async () => {
  await render();
  await act(async () => {
    historyInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
    historyInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }));
  });
  expect(select).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it("keeps newest-first search order and lets users explicitly choose best match", async () => {
  const history = ["git log --all --decorate --oneline", "sudo git status", "git", "git log"];
  await render(1, history, []); await query("git");
  const listed = () => [...container.querySelectorAll(".term-hist-command")].map((node) => node.textContent);
  expect(listed()).toEqual(history);
  const order = container.querySelector<HTMLSelectElement>('[aria-label="History order"]')!;
  expect(order.value).toBe("newest");
  await act(async () => { order.value = "relevance"; order.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(listed()).toEqual(["git", history[0], "git log", "sudo git status"]);
  expect(requestScreenAssist).not.toHaveBeenCalled();
});

it("makes all matching history reachable with bounded pages and keyboard navigation", async () => {
  const history = Array.from({ length: 121 }, (_, index) => `git show revision-${121 - index}`);
  await render(1, history, []); await query("git");
  expect(container.querySelectorAll(".term-hist-item")).toHaveLength(50);
  expect(container.querySelector(".term-hist-pagination")?.textContent).toContain("1–50 of 121");
  await click("Next");
  expect(historyItem().textContent).toBe(history[50]);
  expect(historyInput().getAttribute("aria-activedescendant")).toBe(historyItem().id);
  await act(async () => historyInput().dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true })));
  expect(historyItem().textContent).toBe(history[100]);
  expect(container.querySelectorAll(".term-hist-item")).toHaveLength(21);
  await click("Previous");
  expect(historyItem().textContent).toBe(history[50]);
  await query("revision-1");
  expect(container.querySelector(".term-hist-footer-count")?.textContent).toBe("33 results");
  expect(container.querySelector(".term-hist-pagination")).toBeNull();
  expect(container.querySelectorAll('.term-hist-item[aria-selected="true"]')).toHaveLength(1);
});

it("moves Ctrl+R past a page boundary without skipping or staging commands", async () => {
  const history = Array.from({ length: 60 }, (_, index) => `echo ${index}`);
  await render(1, history, []);
  await act(async () => {
    for (let i = 0; i < 50; i++) historyInput().dispatchEvent(new KeyboardEvent("keydown", { key: "r", ctrlKey: true, bubbles: true }));
  });
  expect(historyItem().textContent).toBe("echo 50");
  expect(historyItem().getAttribute("aria-selected")).toBe("true");
  expect(select).not.toHaveBeenCalled();
});

it("finds reordered words, labels approximate fallback, and reports actual match counts", async () => {
  const history = ["kubectl logs api --namespace prod", ...Array.from({ length: 25 }, (_, i) => `echo ${i}`)];
  await render(1, history, []); await query("prod logs");
  expect(historyItem().textContent).toBe(history[0]);
  expect(container.querySelector(".term-hist-footer-count")?.textContent).toBe("1 result");
  await query("kctl");
  expect(container.textContent).toContain("Showing approximate matches");
  await query("nothing-will-match-this");
  expect(container.querySelector(".term-hist-footer-count")?.textContent).toBe("0 results");
});

it("offers direct copy for multiline results without staging, saving or AI", async () => {
  const command = "printf 'first\\nsecond'\nprintf done";
  await render(1, [command], []);
  await click("Copy");
  expect(writeText).toHaveBeenCalledExactlyOnceWith(command);
  expect(container.querySelector('[role="status"]')?.textContent).toBe("Copied. Nothing was run.");
  expect(select).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
  expect(captureSavedCommand).not.toHaveBeenCalled(); expect(requestScreenAssist).not.toHaveBeenCalled();
});

it("does not associate a newly copied command with an older staging failure", async () => {
  select.mockRejectedValue(new Error("Return to an empty prompt"));
  await render(); await act(async () => historyItem().click());
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  await query("ssh"); await click("Copy");
  expect(writeText).toHaveBeenCalledExactlyOnceWith(rows[1].command);
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelector('[role="status"]')?.textContent).toBe("Copied. Nothing was run.");
});

it("keeps local search ordering available with AI disabled and shows known dates only", async () => {
  fixtures.enabled = false;
  await render();
  expect(container.querySelector('[aria-label="History order"]')).not.toBeNull();
  expect(container.textContent).not.toContain("Ask AI");
  expect(container.querySelectorAll("time")).toHaveLength(1);
  expect(container.querySelector("time")?.getAttribute("datetime")).toBe(new Date(rows[0].timestamp! * 1000).toISOString());
});

it("announces loading and keeps the focused query when history arrives", async () => {
  await act(async () => root.render(createElement(TerminalHistoryPanel, {
    entries: [], rows: [], terminalId: 1, loading: true, onSelect: select, onClose: close,
  })));
  const input = historyInput();
  expect(container.querySelector('[role="listbox"]')?.getAttribute("aria-busy")).toBe("true");
  expect(container.querySelector('[role="status"]')?.textContent).toContain("Loading history");
  await query("git");
  await render();
  expect(historyInput()).toBe(input);
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe("git");
  expect(container.querySelector('[role="listbox"]')?.getAttribute("aria-busy")).toBe("false");
  expect(container.querySelector('[role="option"]')?.textContent).toContain("git status");
  expect(select).not.toHaveBeenCalled();
  expect(requestScreenAssist).not.toHaveBeenCalled();
});

it("shows load failure and retry without discarding available history", async () => {
  const retry = vi.fn();
  await act(async () => root.render(createElement(TerminalHistoryPanel, { entries, loading: false, loadError: "Saved history unavailable", onRetry: retry, onSelect: select, onClose: close })));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Saved history unavailable");
  expect(container.querySelectorAll(".term-hist-item")).toHaveLength(entries.length);
  await click("Retry"); expect(retry).toHaveBeenCalledOnce();
  expect(select).not.toHaveBeenCalled();
});

it("saves the highlighted history command as a draft without staging or AI", async () => {
  await render();
  await query("ssh");
  await click("Save command…");
  expect(captureSavedCommand).toHaveBeenCalledExactlyOnceWith("ssh -L 5432:localhost:5432 db", "terminal-history");
  expect(select).not.toHaveBeenCalled(); expect(requestScreenAssist).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});

it("retains the history picker if draft replacement is cancelled", async () => {
  vi.mocked(captureSavedCommand).mockReturnValue(false);
  await render(); await click("Save command…");
  expect(close).not.toHaveBeenCalled(); expect(select).not.toHaveBeenCalled();
});

it("cannot save a history command while a staging write is pending", async () => {
  const staged = deferred<void>(); select.mockReturnValue(staged.promise);
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>(".term-hist-item")!.click());
  await click("Save command…");
  expect(captureSavedCommand).not.toHaveBeenCalled();
  await act(async () => staged.resolve());
});

it("requires explicit review and send, omits detected secrets and honors exclusions", async () => {
  await startRecall();
  expect(requestScreenAssist).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Local shell history is not your remote host’s history");
  expect(container.textContent).not.toContain("do-not-transmit-this");
  const checkbox = container.querySelector<HTMLInputElement>('[aria-label="Include git status"]')!;
  await act(async () => checkbox.click());
  vi.mocked(requestScreenAssist).mockResolvedValue('{"matches":[]}');
  await click("Find matches");
  const prompt = vi.mocked(requestScreenAssist).mock.calls[0][0].prompt;
  expect(prompt).not.toContain("git status"); expect(prompt).not.toContain("do-not-transmit-this");
  expect(prompt).toContain("ssh -L 5432");
});

it("displays actual stored metadata and stages only a real returned command", async () => {
  await startRecall(); vi.mocked(requestScreenAssist).mockResolvedValue('{"matches":["h2"]}'); await click("Find matches");
  const result = container.querySelector<HTMLButtonElement>(".term-hist-recall-result")!;
  expect(result.textContent).toContain("Date not recorded · Local shell history · Host not recorded");
  await act(async () => result.click());
  expect(select).toHaveBeenCalledExactlyOnceWith(rows[1].command);
});

it("rejects a returned ID excluded by the user", async () => {
  await startRecall();
  await act(async () => container.querySelector<HTMLInputElement>('[aria-label="Include git status"]')!.click());
  vi.mocked(requestScreenAssist).mockResolvedValue('{"matches":["h1"]}'); await click("Find matches");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("outside the reviewed history");
  expect(container.querySelector(".term-hist-recall-result")).toBeNull(); expect(select).not.toHaveBeenCalled();
});

it.each(["query", "terminal", "entries", "rows", "mode", "unmount"])("cancels and ignores late history matches after %s changes", async (change) => {
  await startRecall(); const pending = deferred(); vi.mocked(requestScreenAssist).mockReturnValue(pending.promise); await click("Find matches");
  const signal = vi.mocked(requestScreenAssist).mock.calls[0][0].signal!;
  if (change === "query") await query("docker images");
  if (change === "terminal") await render(2);
  if (change === "entries") await render(1, [...entries]);
  if (change === "rows") await render(1, entries, [...rows]);
  if (change === "mode") await click("Local search");
  if (change === "unmount") await act(async () => root.render(null));
  expect(signal.aborted).toBe(true);
  await act(async () => pending.resolve('{"matches":["h2"]}'));
  expect(container.querySelector(".term-hist-recall-result")).toBeNull(); expect(select).not.toHaveBeenCalled();
});

it("does not offer AI when globally disabled, and aborts when disabled while running", async () => {
  fixtures.enabled = false; await render(); expect(container.textContent).not.toContain("Ask AI");
  fixtures.enabled = true; await startRecall(); vi.mocked(requestScreenAssist).mockReturnValue(new Promise(() => {})); await click("Find matches");
  const signal = vi.mocked(requestScreenAssist).mock.calls[0][0].signal!;
  fixtures.enabled = false; await render(); expect(signal.aborted).toBe(true); expect(container.textContent).not.toContain("Find matches");
});

const promptError = "Husk cannot verify an empty shell prompt. Return to a fresh prompt or copy the command instead.";
function historyInput(): HTMLInputElement { return container.querySelector<HTMLInputElement>(".term-hist-input")!; }
function historyItem(index = 0): HTMLButtonElement { return container.querySelectorAll<HTMLButtonElement>(".term-hist-item")[index]; }
function enter(): void { historyInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }

it("shows a staging refusal in the picker, preserves search and selection, and copies only on request", async () => {
  select.mockRejectedValue(new Error(promptError));
  await render(); await query("git");
  await act(async () => historyItem().click());
  const alert = container.querySelector('[role="alert"]')!;
  expect(alert.textContent).toContain("Could not stage history command");
  expect(alert.textContent).toContain(promptError);
  expect(alert.textContent).toContain("git status");
  expect(historyInput().value).toBe("git");
  expect(historyItem().getAttribute("aria-selected")).toBe("true");
  expect(close).not.toHaveBeenCalled();
  expect(writeText).not.toHaveBeenCalled();
  await click("Copy command");
  expect(writeText).toHaveBeenCalledExactlyOnceWith("git status");
  expect(container.querySelector('[role="status"]')?.textContent).toBe("Copied. Nothing was run.");
  expect(select).toHaveBeenCalledExactlyOnceWith("git status");
  expect(close).not.toHaveBeenCalled();
});

it("catches synchronous staging errors from existing consumers", async () => {
  select.mockImplementation(() => { throw new Error(promptError); });
  await render();
  await act(async () => enter());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(promptError);
  expect(close).not.toHaveBeenCalled();
});

it.each(["mouse", "Enter"])("awaits %s staging success and lets the terminal close only after confirmation", async (input) => {
  const pending = deferred<void>();
  select.mockImplementation(async () => { await pending.promise; close(); });
  await render();
  await act(async () => { if (input === "mouse") historyItem().click(); else enter(); });
  expect(select).toHaveBeenCalledExactlyOnceWith("git status");
  expect(close).not.toHaveBeenCalled();
  expect(container.querySelector('.term-hist-list')?.getAttribute("aria-busy")).toBe("true");
  expect(historyItem().disabled).toBe(true);
  await act(async () => pending.resolve());
  expect(close).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("locks duplicate clicks and Enter even before the pending state renders", async () => {
  const pending = deferred<void>(); select.mockReturnValue(pending.promise);
  await render();
  await act(async () => { historyItem().click(); historyItem().click(); enter(); });
  await act(async () => enter());
  expect(select).toHaveBeenCalledExactlyOnceWith("git status");
  await act(async () => pending.reject(new Error(promptError)));
  expect(historyItem().disabled).toBe(false);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(promptError);
  select.mockResolvedValue(undefined);
  await act(async () => enter());
  expect(select).toHaveBeenCalledTimes(2);
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("reports clipboard failures inline without an unhandled rejection and permits retry", async () => {
  select.mockRejectedValue(new Error(promptError));
  vi.mocked(writeText).mockRejectedValueOnce(new Error("Clipboard unavailable"));
  await render(); await act(async () => historyItem().click());
  await click("Copy command");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Could not copy command: Clipboard unavailable");
  expect(container.querySelector('[role="status"]')).toBeNull();
  await click("Copy command");
  expect(writeText).toHaveBeenCalledTimes(2);
  expect(container.querySelector('[role="status"]')?.textContent).toContain("Copied");
  expect(container.textContent).not.toContain("Clipboard unavailable");
  expect(close).not.toHaveBeenCalled();
});

it.each(["terminal", "unmount"])("ignores a late staging refusal after %s changes", async (change) => {
  const pending = deferred<void>(); select.mockReturnValue(pending.promise);
  await render(); await act(async () => historyItem().click());
  if (change === "terminal") await render(2);
  else await act(async () => root.render(null));
  await act(async () => pending.reject(new Error(promptError)));
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(close).not.toHaveBeenCalled();
});

it.each(["success", "failure"])("ignores late clipboard %s for a superseded staging refusal", async (result) => {
  const pending = deferred<void>(); vi.mocked(writeText).mockReturnValue(pending.promise);
  select.mockRejectedValue(new Error(promptError));
  await render(); await act(async () => historyItem().click());
  await click("Copy command");
  await act(async () => historyItem(1).click());
  await act(async () => {
    if (result === "success") pending.resolve();
    else pending.reject(new Error("Old clipboard failure"));
  });
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(rows[1].command);
  expect(container.querySelector('[role="status"]')).toBeNull();
  expect(container.textContent).not.toContain("Old clipboard failure");
});

it("shows the same inline recovery when an AI-recalled history result cannot be staged", async () => {
  select.mockRejectedValue(new Error(promptError));
  await startRecall(); vi.mocked(requestScreenAssist).mockResolvedValue('{"matches":["h2"]}'); await click("Find matches");
  await act(async () => historyItem().click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(promptError);
  await click("Copy command");
  expect(writeText).toHaveBeenCalledExactlyOnceWith(rows[1].command);
  expect(close).not.toHaveBeenCalled();
});

it("says when nothing matches, with a next step, and keeps a long command whole in its name and tooltip", async () => {
  const long = `kubectl logs deploy/api --since=1h ${"--selector tier=backend ".repeat(12)}`.trim();
  await render(1, [long, "git status"], []); await query("no-such-command-anywhere");
  const empty = container.querySelector(".term-hist-empty")!;
  expect(empty.getAttribute("role")).toBe("status");
  expect(empty.querySelector("strong")?.textContent).toBe("No matching history");
  expect(empty.querySelector("small")?.textContent).toContain("Ask AI");
  // Nothing to stage: the key dims with Copy and Save beside it.
  const stage = () => [...container.querySelectorAll(".search-dialog-key")].find((key) => key.textContent?.includes("Stage"));
  expect(stage()?.classList.contains("is-idle")).toBe(true);
  fixtures.enabled = false; await render(1, [long, "git status"], []);
  expect(container.querySelector(".term-hist-empty")?.textContent).not.toContain("Ask AI");
  await query("kubectl");
  expect(stage()?.classList.contains("is-idle")).toBe(false);
  const row = container.querySelector<HTMLButtonElement>(".term-hist-item")!;
  // Highlighted rows expand the command; its accessible text and tooltip remain complete.
  expect(row.querySelector(".term-hist-command")?.textContent).toBe(long);
  expect(row.title.split("\n")[0]).toBe(long);
  expect(select).not.toHaveBeenCalled();
});

it("names how the search works on the field and in the empty state, not as a line of its own", async () => {
  await render();
  expect(historyInput().title).toBe("Search words in any order · up to 10,000 recent local commands");
  expect(container.textContent).not.toContain("Search words in any order");
  await query("no-such-command-anywhere");
  expect(container.querySelector(".term-hist-empty")?.textContent).toContain("up to 10,000 recent local commands");
  await click("Ask AI");
  expect(historyInput().title).toBe("");
});

it("tells an empty history apart from a search without matches", async () => {
  await render(1, [], []);
  const empty = container.querySelector(".term-hist-empty")!;
  expect(empty.getAttribute("role")).toBe("status");
  expect(empty.querySelector("strong")?.textContent).toBe("No commands yet");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("shows each row's age from the moment the dialog opened, with the exact date in its title", async () => {
  const opened = new Date(2027, 0, 2, 13, 30).getTime();
  const clock = vi.spyOn(Date, "now").mockReturnValue(opened);
  try {
    const at = (offset: number) => Math.floor((opened - offset) / 1000);
    const aged = [{ command: "git status", timestamp: at(120_000) }, { command: "npm test", timestamp: at(86_400_000) }];
    await render(1, aged.map((row) => row.command), aged);
    const ages = () => [...container.querySelectorAll("time")].map((node) => node.textContent?.trim());
    expect(ages()).toEqual(["2 min ago", "yesterday"]);
    expect(historyItem().title).toContain(new Date(aged[0].timestamp * 1000).toLocaleString());
    // Nothing ticks while the dialog is open: a later render keeps its clock.
    clock.mockReturnValue(opened + 600_000);
    await query("git");
    expect(ages()).toEqual(["2 min ago"]);
  } finally { clock.mockRestore(); }
});

it("says in words that a command last failed, and keeps its full outcome in the title", async () => {
  const run = (id: number, command: string, event_type: string): TimelineEvent => ({
    id, ts: id * 1000, workspace_id: "/repo", event_type, summary: "", sensitivity: 0,
    metadata_json: JSON.stringify({ command, commandFormat: EXACT_TIMELINE_COMMAND_FORMAT }),
  });
  fixtures.events = [run(1, "git status", "command"), run(2, "git status", "command_failed"), run(3, rows[1].command, "command")];
  await render();
  const failed = historyItem(0), once = historyItem(1);
  expect(failed.querySelector(".is-failed")?.textContent?.trim()).toBe("Failed");
  expect(failed.querySelector(".term-hist-metadata")?.textContent).toContain("2 runs");
  expect(failed.title).toContain("2 runs here · last failed");
  // One ordinary run without a recorded date adds nothing to the row.
  expect(once.querySelector(".term-hist-metadata")).toBeNull();
  expect(once.title).toContain("1 run here");
});

it("keeps the error and consent text selectable, and does not call an unread history empty", async () => {
  await act(async () => root.render(createElement(TerminalHistoryPanel, { entries: [], loading: false, loadError: "Could not read saved shell history.", onRetry: vi.fn(), onSelect: select, onClose: close })));
  const pressed = (node: Element) => { const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }); node.dispatchEvent(down); return down.defaultPrevented; };
  expect(pressed(container.querySelector('[role="alert"] span')!)).toBe(false);
  const empty = container.querySelector(".term-hist-empty")!;
  expect(empty.textContent).toContain("No commands from this terminal yet");
  expect(empty.textContent).not.toContain("No commands yet");
  // The dialog's own surface still leaves the search field and its caret alone.
  expect(pressed(empty)).toBe(true);
  await startRecall();
  expect(pressed(container.querySelector(".term-hist-recall p")!)).toBe(false);
});
