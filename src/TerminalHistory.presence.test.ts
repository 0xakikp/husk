// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./settings/preferences", () => ({ usePrefs: () => ({ aiEnabled: true, fontFamily: "system" }) }));
vi.mock("./ai/screenAssist", () => ({ requestScreenAssist: vi.fn(), parseScreenObject: (response: string) => JSON.parse(response) }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("./workflows/savedCommandCapture", () => ({ captureSavedCommand: vi.fn() }));
import { TerminalHistoryPanel } from "./TerminalHistory";
import { requestScreenAssist } from "./ai/screenAssist";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { captureSavedCommand } from "./workflows/savedCommandCapture";

let root: Root;
let container: HTMLDivElement;
const entries = ["git status", "git log"];
const select = vi.fn();
const close = vi.fn();
async function render(open = true) {
  await act(async () => root.render(createElement(TerminalHistoryPanel, { open, entries, terminalId: 1, loading: false, onSelect: select, onClose: close })));
}
async function click(text: string) {
  const button = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent === text);
  expect(button).toBeDefined();
  await act(async () => button!.click());
}
function input() { return container.querySelector<HTMLInputElement>(".term-hist-input")!; }
function deferred<T = void>() {
  let resolve!: (result: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  select.mockReset();
  vi.mocked(writeText).mockReset().mockResolvedValue();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

it("retains only an inert, inaccessible visual shell while closed", async () => {
  await render();
  expect(document.activeElement).toBe(input());
  await render(false);
  const dialog = container.querySelector<HTMLElement>(".term-hist")!;
  expect(dialog.dataset.state).toBe("closed");
  expect(dialog.hasAttribute("inert")).toBe(true);
  expect(dialog.getAttribute("aria-hidden")).toBe("true");
  expect(dialog.hasAttribute("aria-modal")).toBe(false);
  expect(container.querySelector(".term-hist-backdrop")?.hasAttribute("inert")).toBe(true);
  await click("git status");
  await click("Copy");
  await click("Save command…");
  await click("esc");
  expect(select).not.toHaveBeenCalled();
  expect(writeText).not.toHaveBeenCalled();
  expect(captureSavedCommand).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it("releases background keystrokes immediately on close and reclaims focus on reopen", async () => {
  await render();
  await click("esc");
  const key = new KeyboardEvent("keydown", { key: "x", bubbles: true, cancelable: true });
  await act(async () => document.body.dispatchEvent(key));
  expect(key.defaultPrevented).toBe(false);
  expect(input().value).toBe("");
  expect(close).toHaveBeenCalledOnce();
  await render(false);
  const background = document.createElement("input");
  document.body.append(background);
  background.focus();
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  await act(async () => background.dispatchEvent(escape));
  expect(escape.defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(background);
  await render(true);
  expect(document.activeElement).toBe(input());
  expect(container.querySelector(".term-hist")?.hasAttribute("inert")).toBe(false);
  background.remove();
});

it("aborts AI recall on controlled close and ignores its late response after reopening", async () => {
  const pending = deferred<string>();
  vi.mocked(requestScreenAssist).mockReturnValueOnce(pending.promise);
  await render();
  await click("Ask AI");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), "status");
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Find matches");
  const calls = vi.mocked(requestScreenAssist).mock.calls;
  const signal = calls[calls.length - 1][0].signal!;
  await render(false);
  expect(signal.aborted).toBe(true);
  await render(true);
  await act(async () => pending.resolve('{"matches":[{"id":"h1"}]}'));
  expect(container.querySelector(".term-hist-recall-result")).toBeNull();
});

it("ignores an old staging failure and does not unlock a new staging operation after reopening", async () => {
  const old = deferred();
  const current = deferred();
  select.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  await render();
  await click("git status");
  await render(false);
  await render(true);
  await click("git status");
  expect(select).toHaveBeenCalledTimes(2);
  await act(async () => old.reject(new Error("stale failure")));
  expect(container.textContent).not.toContain("stale failure");
  expect(input().readOnly).toBe(true);
  await act(async () => current.resolve());
  expect(input().readOnly).toBe(false);
});

it("ignores a clipboard completion from a previous open cycle", async () => {
  const pending = deferred();
  vi.mocked(writeText).mockReturnValueOnce(pending.promise);
  await render();
  await click("Copy");
  await render(false);
  await render(true);
  await act(async () => pending.resolve());
  expect(container.textContent).not.toContain("Copied. Nothing was run.");
});
