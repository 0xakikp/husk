// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ ask: vi.fn(), focus: vi.fn(), history: vi.fn(() => true), prefs: { aiEnabled: true } }));
vi.mock("../ai/bubbleStore", () => ({ askAboutFocusedTerminal: mock.ask }));
vi.mock("./registry", () => ({ getSessionHandle: () => ({ focus: mock.focus }), openTerminalHistory: mock.history }));
vi.mock("../settings/preferences", () => ({ usePrefs: () => mock.prefs }));
import { TerminalPaneHeader } from "./TerminalPaneHeader";
import { CommandCenterContext, commandCenterShortcut } from "../shell/menuShortcuts";

let host: HTMLDivElement; let root: Root;
const onFocus = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mock.ask.mockReset(); mock.focus.mockReset(); mock.history.mockReset().mockReturnValue(true); onFocus.mockReset(); mock.prefs.aiEnabled = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const render = () => act(async () => root.render(
  <TerminalPaneHeader leafId={2} label="Terminal 2" active={false} onFocus={onFocus} onClose={vi.fn()} onSplit={vi.fn()} onOpenLogs={vi.fn()} />,
));
const renderWith = (open: () => void, active: boolean) => act(async () => root.render(
  <CommandCenterContext.Provider value={open}>
    <TerminalPaneHeader leafId={2} label="Terminal 2" active={active} onFocus={onFocus} onClose={vi.fn()} onSplit={vi.fn()} onOpenLogs={vi.fn()} />
  </CommandCenterContext.Provider>,
));
const openMenu = () => act(async () => host.querySelector(".pane-header")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 20, clientY: 20 })));
/** An entry's label: its text without the shortcut hint, which is aria-hidden. */
const label = (node: Element) => [...node.childNodes]
  .filter((child) => !(child instanceof Element && child.getAttribute("aria-hidden") === "true")).map((child) => child.textContent).join("").trim();
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const item = (text: string) => items().find((node) => label(node) === text);

it("asks about this pane by focusing it first, then opening Ask Glyph with its output attached", async () => {
  await render();
  await openMenu();
  const ask = item("Ask about this pane");
  expect(ask).toBeDefined();
  await act(async () => { ask!.click(); });
  expect(onFocus).toHaveBeenCalledTimes(1);
  expect(mock.focus).toHaveBeenCalledTimes(1);
  expect(mock.ask).toHaveBeenCalledTimes(1);
  expect(onFocus.mock.invocationCallOrder[0]).toBeLessThan(mock.ask.mock.invocationCallOrder[0]);
});

it("does not offer Ask about this pane while AI is turned off", async () => {
  mock.prefs.aiEnabled = false;
  await render();
  await openMenu();
  expect(item("Focus pane")).toBeDefined();
  expect(item("Ask about this pane")).toBeUndefined();
});

it("keeps a visible Restore on a maximized pane, and none otherwise", async () => {
  const toggle = vi.fn();
  await act(async () => root.render(
    <TerminalPaneHeader leafId={2} label="Terminal 2" active onFocus={onFocus} onClose={vi.fn()} onSplit={vi.fn()} onOpenLogs={vi.fn()} maximized={false} onToggleMaximize={toggle} />,
  ));
  expect(host.querySelector('[aria-label="Restore split layout"]')).toBeNull();
  await act(async () => root.render(
    <TerminalPaneHeader leafId={2} label="Terminal 2" active onFocus={onFocus} onClose={vi.fn()} onSplit={vi.fn()} onOpenLogs={vi.fn()} maximized onToggleMaximize={toggle} />,
  ));
  const restore = host.querySelector<HTMLButtonElement>('[aria-label="Restore split layout"]')!;
  expect(restore.title).toContain("double-click");
  await act(async () => { restore.click(); });
  expect(toggle).toHaveBeenCalledTimes(1);
  expect(mock.focus).toHaveBeenCalledTimes(1);
});

it("ends the active pane's menu with the Command Center and Recall, each once, by the existing handlers", async () => {
  const open = vi.fn();
  await renderWith(open, true);
  await openMenu();
  const labels = items().map(label);
  expect(labels.slice(0, 2)).toEqual(["Focus pane", "Ask about this pane"]);
  expect(labels.slice(-3)).toEqual(["Close pane", "Command Center…", "Search command history…"]);
  expect(labels.filter((entry) => entry === "Command Center…")).toHaveLength(1);
  expect(item("Command Center…")!.previousElementSibling?.getAttribute("role")).toBe("separator");
  const recall = item("Search command history…")!;
  expect(recall.getAttribute("aria-keyshortcuts")).toBe("Control+R");
  expect(recall.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe("Ctrl+R");
  await act(async () => { recall.click(); });
  expect(mock.history).toHaveBeenCalledExactlyOnceWith(2);
  expect(mock.ask).not.toHaveBeenCalled();
  await openMenu();
  const center = item("Command Center…")!;
  expect(center.getAttribute("aria-keyshortcuts")).toBe(commandCenterShortcut().aria);
  expect(center.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe(commandCenterShortcut().label);
  await act(async () => { center.click(); });
  expect(open).toHaveBeenCalledExactlyOnceWith();
  expect(mock.history).toHaveBeenCalledTimes(1);
});

it("leaves Recall out of another pane's header, and both entries out where no Command Center is offered", async () => {
  await renderWith(vi.fn(), false);
  await openMenu();
  expect(item("Command Center…")).toBeDefined();
  expect(item("Search command history…")).toBeUndefined();
  await act(async () => root.unmount());
  root = createRoot(host);
  await render();
  await openMenu();
  expect(item("Close pane")).toBeDefined();
  expect(item("Command Center…")).toBeUndefined();
  expect(item("Search command history…")).toBeUndefined();
  expect(items().slice(-1)[0]!.previousElementSibling?.getAttribute("role")).toBe("separator");
});
