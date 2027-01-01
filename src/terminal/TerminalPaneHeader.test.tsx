// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ ask: vi.fn(), focus: vi.fn(), prefs: { aiEnabled: true } }));
vi.mock("../ai/bubbleStore", () => ({ askAboutFocusedTerminal: mock.ask }));
vi.mock("./registry", () => ({ getSessionHandle: () => ({ focus: mock.focus }) }));
vi.mock("../settings/preferences", () => ({ usePrefs: () => mock.prefs }));
import { TerminalPaneHeader } from "./TerminalPaneHeader";

let host: HTMLDivElement; let root: Root;
const onFocus = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mock.ask.mockReset(); mock.focus.mockReset(); onFocus.mockReset(); mock.prefs.aiEnabled = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const render = () => act(async () => root.render(
  <TerminalPaneHeader leafId={2} label="Terminal 2" active={false} onFocus={onFocus} onClose={vi.fn()} onSplit={vi.fn()} onOpenLogs={vi.fn()} />,
));
const openMenu = () => act(async () => host.querySelector(".pane-header")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 20, clientY: 20 })));
const item = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((node) => node.textContent?.trim() === label);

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
