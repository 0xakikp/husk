// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commandSummary, observedWorkflowSteps, TerminalNavigation } from "./TerminalNavigation";
import { clearWorkflowCaptureRequest, getWorkflowCaptureRequest } from "../workflows/captureRequest";
import type { CommandOutput, ScrollNavigationSnapshot, TerminalScrollNavigation } from "./scrollNavigation";

const clipboard = vi.hoisted(() => ({ writeText: vi.fn(async (_text: string) => {}) }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => clipboard);
const toast = vi.hoisted(() => vi.fn());
vi.mock("../toast", () => ({ toast }));
const investigateCommand = vi.hoisted(() => vi.fn());
vi.mock("./investigateCommand", () => ({ investigateCommand }));

const HELP_KEY = "husk.terminal.scroll-navigation.help-dismissed.v2";
let root: Root;
let host: HTMLDivElement;
let outside: HTMLButtonElement;
let mounted: boolean;
const onFocus = vi.fn();
const onBusy = vi.fn();
const onReturnFocus = vi.fn();
const hostKey = vi.fn();
const hostPointer = vi.fn();
const hostMouse = vi.fn();
const hostContext = vi.fn();
const hostWheel = vi.fn();

function fixture(patch: Partial<ScrollNavigationSnapshot> = {}) {
  let snapshot: ScrollNavigationSnapshot = {
    enabled: true, viewportRow: 1_000, baseRow: 1_000, rows: 30, atBottom: true,
    hasNewOutput: false, commands: [], currentCommandId: null, canGoBack: false, notice: null, peek: null, ...patch,
  };
  const listeners = new Set<() => void>();
  const update = (patch: Partial<ScrollNavigationSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };
  const move = (ratio: number) => {
    if (!snapshot.peek) return;
    const bounded = Math.max(0, Math.min(1, ratio));
    update({ peek: { ...snapshot.peek, ratio: bounded, line: Math.round(bounded * snapshot.peek.spanRows), lines: [`Output at ${Math.round(bounded * snapshot.peek.spanRows)}`] } });
  };
  const scroll = (row: number) => {
    const viewportRow = Math.max(0, Math.min(snapshot.baseRow, Math.round(row)));
    update({ viewportRow, atBottom: viewportRow === snapshot.baseRow, peek: null });
  };
  const api = {
    subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => snapshot,
    setActive: vi.fn(),
    scrollToRatio: vi.fn((ratio: number) => scroll(ratio * snapshot.baseRow)),
    scrollBy: vi.fn((rows: number) => scroll(snapshot.viewportRow + rows)),
    beginPeek: vi.fn((ratio?: number) => {
      update({ peek: { line: snapshot.viewportRow, lines: ["Preview output"], spanRows: snapshot.baseRow, ratio: snapshot.viewportRow / snapshot.baseRow, expired: false } });
      move(ratio ?? snapshot.viewportRow / snapshot.baseRow);
    }),
    movePeekTo: vi.fn(move),
    movePeekBy: vi.fn((rows: number) => {
      if (snapshot.peek) move(snapshot.peek.ratio + rows / snapshot.peek.spanRows);
    }),
    cancelPeek: vi.fn(() => { if (snapshot.peek) update({ peek: null }); }),
    commitPeek: vi.fn(() => {
      if (snapshot.peek) update({ viewportRow: snapshot.peek.line, atBottom: snapshot.peek.line === snapshot.baseRow, peek: null, canGoBack: true });
    }),
    latest: vi.fn(() => update({ viewportRow: snapshot.baseRow, atBottom: true, hasNewOutput: false, canGoBack: true })),
    back: vi.fn(), jumpCommand: vi.fn(), jumpCommandEnd: vi.fn(), adjacentCommand: vi.fn(),
    commandOutput: vi.fn((_id: number): CommandOutput | null => null),
    clearNotice: vi.fn(() => update({ notice: null })),
  };
  return { api, navigation: api as unknown as TerminalScrollNavigation, update, snapshot: () => snapshot, listeners };
}
type Fixture = ReturnType<typeof fixture>;
let model: Fixture;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  localStorage.clear();
  host = document.createElement("div"); document.body.append(host);
  outside = document.createElement("button"); outside.textContent = "Outside"; document.body.append(outside);
  root = createRoot(host); mounted = true;
  model = fixture();
  onReturnFocus.mockImplementation(() => outside.focus());
});
afterEach(async () => {
  if (mounted) await act(async () => root.unmount());
  host.remove(); outside.remove();
});

async function render(active = true) {
  await act(async () => root.render(<div onKeyDown={hostKey} onKeyUp={hostKey} onPointerDown={hostPointer} onPointerUp={hostPointer} onMouseDown={hostMouse} onClick={hostMouse} onContextMenu={hostContext} onWheel={hostWheel}>
    <TerminalNavigation navigation={model.navigation} active={active} onFocus={onFocus} onBusyChange={onBusy} onReturnFocus={onReturnFocus} />
  </div>));
}
function button(label: string) {
  return [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent?.trim() === label || node.getAttribute("aria-label") === label)!;
}
function rail() { return host.querySelector<HTMLInputElement>('input[type="range"]')!; }
async function click(label: string) {
  const node = button(label); expect(node).toBeDefined();
  await act(async () => node.click());
}
async function key(target: HTMLElement, value: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: value, ...options });
  await act(async () => target.dispatchEvent(event));
  return event;
}
async function pointer(target: HTMLElement, type: string, options: PointerEventInit = {}) {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 7, isPrimary: true, clientX: 200, clientY: 100, ...options });
  await act(async () => target.dispatchEvent(event));
  return event;
}
async function wheel(target: HTMLElement, options: WheelEventInit = {}) {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...options });
  // happy-dom's WheelEvent omits MouseEvent modifier properties.
  Object.defineProperties(event, { ctrlKey: { value: options.ctrlKey ?? false }, metaKey: { value: options.metaKey ?? false } });
  await act(async () => target.dispatchEvent(event));
  return event;
}
function preparePointer() {
  const input = rail();
  vi.spyOn(input, "getBoundingClientRect").mockReturnValue({ top: 0, left: 190, width: 20, height: 200, right: 210, bottom: 200, x: 190, y: 0, toJSON: () => ({}) });
  const track = host.querySelector<HTMLElement>("[data-terminal-navigation-track]")!;
  const thumb = host.querySelector<HTMLElement>("[data-terminal-navigation-thumb]")!;
  vi.spyOn(track, "getBoundingClientRect").mockReturnValue({ top: 6, left: 199, width: 2, height: 188, right: 201, bottom: 194, x: 199, y: 6, toJSON: () => ({}) });
  vi.spyOn(thumb, "getBoundingClientRect").mockImplementation(() => {
    const snapshot = model.snapshot();
    const top = 6 + (snapshot.peek?.ratio ?? snapshot.viewportRow / snapshot.baseRow) * 164;
    return { top, left: 197, width: 6, height: 24, right: 203, bottom: top + 24, x: 197, y: top, toJSON: () => ({}) };
  });
  const captures = new Set<number>();
  Object.assign(input, {
    setPointerCapture: vi.fn((id: number) => captures.add(id)),
    hasPointerCapture: vi.fn((id: number) => captures.has(id)),
    releasePointerCapture: vi.fn((id: number) => captures.delete(id)),
  });
  return input;
}
async function setInput(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("starts unobtrusively, shows contextual help on scroll-away, and persists only dismissal", async () => {
  const storage = vi.spyOn(Storage.prototype, "setItem");
  await render();
  expect(host.querySelector('[aria-label="Terminal navigation tip"]')).toBeNull();
  expect(host.querySelector('[aria-label="How to navigate terminal output"]')).toBeNull();
  expect(button("↓ Latest")).toBeUndefined();
  await act(async () => model.update({ viewportRow: 400, atBottom: false }));
  expect(host.querySelector('[aria-label="Terminal navigation tip"]')?.textContent).toContain("Jobs keep running");
  expect(onBusy).toHaveBeenLastCalledWith(false);
  await click("Got it");
  expect(storage).toHaveBeenCalledExactlyOnceWith(HELP_KEY, "1");
  expect(host.querySelector('[aria-label="Terminal navigation tip"]')).toBeNull();
  await click("Output navigation help");
  expect(host.textContent).toContain("F6");
  expect(host.textContent).toContain("restored output may not have them");
  expect(host.textContent).toContain("Browsing does not pause jobs or execute commands");
});

it("honors remembered dismissal and still offers explicit help", async () => {
  localStorage.setItem(HELP_KEY, "1");
  model = fixture({ viewportRow: 400, atBottom: false });
  await render();
  expect(host.querySelector('[aria-label="Terminal navigation tip"]')).toBeNull();
  await click("Output navigation help");
  expect(host.querySelector('[aria-label="How to navigate terminal output"]')).not.toBeNull();
});

it("teaches the changed scrollbar behavior even if the old preview-only help was dismissed", async () => {
  localStorage.setItem("husk.terminal.scroll-navigation.help-dismissed.v1", "1");
  model = fixture({ viewportRow: 400, atBottom: false });
  await render();
  expect(host.querySelector('[aria-label="Terminal navigation tip"]')).not.toBeNull();
  await click("Output navigation help");
  const help = host.querySelector('[aria-label="How to navigate terminal output"]')!;
  expect(help.textContent).toContain("scrollbar to move through output immediately");
  expect(help.textContent).toContain("Mouse-wheel and two-finger trackpad scrolling work normally");
  expect(help.textContent).toContain("Preview");
  expect(help.textContent).toContain("Alt/Option");
});

it("continues with an in-memory dismissal when storage reads and writes are blocked", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  model = fixture({ viewportRow: 400, atBottom: false });
  await render(); await click("Dismiss navigation tip");
  await act(async () => model.update({ atBottom: true }));
  await act(async () => model.update({ atBottom: false }));
  expect(host.querySelector('[aria-label="Terminal navigation tip"]')).toBeNull();
  await click("Output navigation help");
  expect(host.querySelector('[aria-label="How to navigate terminal output"]')).not.toBeNull();
});

it("scrolls keyboard steps immediately by default without requiring Enter", async () => {
  await render(); const input = rail();
  await act(async () => input.focus());
  await key(input, "ArrowUp"); await key(input, "ArrowUp"); await key(input, "PageUp");
  expect(model.snapshot().viewportRow).toBe(968);
  expect(model.api.scrollBy.mock.calls).toEqual([[-1], [-1], [-30]]);
  expect(model.snapshot().peek).toBeNull();
  expect(model.api.beginPeek).not.toHaveBeenCalled();
  expect(input.getAttribute("aria-valuetext")).not.toContain("preview only");
  await key(input, "Home"); expect(model.snapshot().viewportRow).toBe(0);
  await key(input, "End"); expect(model.snapshot().viewportRow).toBe(1000);
  await key(input, "ArrowLeft"); expect(model.snapshot().viewportRow).toBe(999);
  await key(input, "Enter"); expect(model.api.commitPeek).not.toHaveBeenCalled();
  await key(input, "Escape"); expect(onReturnFocus).toHaveBeenCalledTimes(1);
  expect(hostKey).not.toHaveBeenCalled();
});

it("offers an explicit preview toggle that focuses the rail and can return to normal scrolling", async () => {
  await render();
  const toggle = button("Preview output before jumping");
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  await click("Preview output before jumping");
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  expect(document.activeElement).toBe(rail());
  await key(rail(), "PageUp");
  expect(model.snapshot().viewportRow).toBe(1000);
  expect(model.snapshot().peek?.line).toBe(970);
  await click("Preview output before jumping");
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  expect(model.snapshot().peek).toBeNull();
  await key(rail(), "PageUp");
  expect(model.snapshot().viewportRow).toBe(970);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("supports a one-off Alt keyboard preview without enabling persistent preview mode", async () => {
  await render(); const input = rail(); await act(async () => input.focus());
  await key(input, "PageUp", { altKey: true });
  expect(model.snapshot().viewportRow).toBe(1000);
  expect(model.snapshot().peek?.line).toBe(970);
  expect(button("Preview output before jumping").getAttribute("aria-pressed")).toBe("false");
  await key(input, "ArrowUp"); expect(model.snapshot().peek?.line).toBe(969);
  await key(input, "Escape");
  await key(input, "ArrowUp"); expect(model.snapshot().viewportRow).toBe(999);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("does not persist preview mode and returns to direct scrolling when a pane reactivates", async () => {
  const storage = vi.spyOn(Storage.prototype, "setItem");
  await render(); await click("Preview output before jumping");
  expect(button("Preview output before jumping").getAttribute("aria-pressed")).toBe("true");
  await render(false); await render();
  expect(button("Preview output before jumping").getAttribute("aria-pressed")).toBe("false");
  await key(rail(), "PageUp");
  expect(model.snapshot().viewportRow).toBe(970);
  expect(model.snapshot().peek).toBeNull();
  expect(storage).not.toHaveBeenCalled();
});

it("previews repeated keyboard steps only in optional preview mode until Enter", async () => {
  await render(); const input = rail();
  expect(input.getAttribute("aria-orientation")).toBe("vertical");
  await click("Preview output before jumping");
  await key(input, "ArrowUp"); await key(input, "ArrowUp"); await key(input, "PageUp");
  expect(model.api.beginPeek).toHaveBeenCalledTimes(1);
  expect(model.snapshot().peek?.line).toBe(968);
  expect(model.snapshot().viewportRow).toBe(1000);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
  expect(input.getAttribute("aria-valuetext")).toContain("preview only");
  await key(input, "Home"); expect(model.snapshot().peek?.line).toBe(0);
  await key(input, "End"); expect(model.snapshot().peek?.line).toBe(1000);
  await key(input, "ArrowLeft"); await key(input, "Enter");
  expect(model.snapshot().viewportRow).toBe(999);
  expect(model.api.commitPeek).toHaveBeenCalledTimes(1);
  expect(hostKey).not.toHaveBeenCalled();
  expect(onReturnFocus).not.toHaveBeenCalled();
});

it("cancels preview on Escape, then explicitly returns focus on a second Escape", async () => {
  await render(); const input = rail(); await click("Preview output before jumping");
  await key(input, "ArrowUp");
  const escape = await key(input, "Escape");
  expect(escape.defaultPrevented).toBe(true); expect(model.snapshot().peek).toBeNull();
  expect(document.activeElement).toBe(input); expect(onReturnFocus).not.toHaveBeenCalled();
  await key(input, "Escape");
  expect(onReturnFocus).toHaveBeenCalledTimes(1); expect(document.activeElement).toBe(outside);
  expect(onBusy).toHaveBeenLastCalledWith(false);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("lets Tab move focus normally while cancelling an uncommitted preview", async () => {
  await render(); const input = rail(); await click("Preview output before jumping");
  await key(input, "PageUp"); const tab = await key(input, "Tab");
  expect(tab.defaultPrevented).toBe(false); expect(model.snapshot().peek).toBeNull();
  await act(async () => outside.focus());
  expect(onBusy).toHaveBeenLastCalledWith(false); expect(hostKey).not.toHaveBeenCalled();
  expect(model.api.commitPeek).not.toHaveBeenCalled(); expect(onReturnFocus).not.toHaveBeenCalled();
});

it("scrolls native range changes immediately using the current scrollback length", async () => {
  await render(); const input = rail();
  await setInput(input, "2500");
  expect(model.snapshot().viewportRow).toBe(250);
  await act(async () => model.update({ baseRow: 2_000 }));
  await setInput(input, "5000");
  expect(model.snapshot().viewportRow).toBe(1000);
  expect(model.api.scrollToRatio.mock.calls).toEqual([[0.25], [0.5]]);
  expect(model.api.beginPeek).not.toHaveBeenCalled();
  expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("supports optional preview range changes without resetting the frozen preview span", async () => {
  await render(); const input = rail();
  await click("Preview output before jumping");
  await setInput(input, "2500");
  await act(async () => model.update({ baseRow: 2_000 }));
  await setInput(input, "5000");
  expect(model.api.beginPeek).toHaveBeenCalledTimes(1);
  expect(model.snapshot().peek?.spanRows).toBe(1000);
  expect(model.snapshot().peek?.line).toBe(500);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("scrolls a normal drag immediately, regardless of Alt changes after it starts", async () => {
  await render(); const input = preparePointer();
  expect(input.hasAttribute("data-dragging")).toBe(false);
  await pointer(input, "pointerdown");
  expect(model.snapshot().viewportRow).toBe(500);
  expect(model.snapshot().peek).toBeNull();
  expect(input.setPointerCapture).toHaveBeenCalledWith(7);
  expect(input.getAttribute("data-dragging")).toBe("true");
  await pointer(input, "pointermove", { clientX: 116, clientY: 141, altKey: true });
  expect(model.snapshot().viewportRow).toBe(750);
  expect(model.api.beginPeek).not.toHaveBeenCalled();
  await pointer(input, "pointerup", { clientX: 116, clientY: 141 });
  expect(model.snapshot().viewportRow).toBe(750);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
  expect(input.releasePointerCapture).toHaveBeenCalledWith(7);
  expect(input.hasAttribute("data-dragging")).toBe(false);
  expect(hostPointer).not.toHaveBeenCalled();
  expect(onReturnFocus).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(outside);
  expect(onBusy).toHaveBeenLastCalledWith(false);
});

it("grabs the normal thumb without jumping and preserves its grab offset while dragging", async () => {
  model = fixture({ viewportRow: 500, atBottom: false });
  await render(); const input = preparePointer();
  // The 24px thumb spans y88..112. Grabbing its upper quarter must not center it.
  await pointer(input, "pointerdown", { clientY: 94 });
  expect(model.snapshot().viewportRow).toBe(500);
  await pointer(input, "pointermove", { clientY: 135 });
  expect(model.snapshot().viewportRow).toBe(750);
  await pointer(input, "pointerup", { clientY: 135 });
  expect(model.snapshot().peek).toBeNull();
  expect(model.api.beginPeek).not.toHaveBeenCalled();
});

it.each(["pointercancel", "lostpointercapture"])("ends a normal drag on %s without undoing an immediate scroll", async (eventName) => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown");
  expect(input.getAttribute("data-dragging")).toBe("true");
  await pointer(input, "pointermove", { clientY: 141 });
  expect(model.snapshot().viewportRow).toBe(750);
  await pointer(input, eventName);
  expect(input.hasAttribute("data-dragging")).toBe(false);
  await pointer(input, "pointermove", { clientY: 182 });
  await pointer(input, "pointerup", { clientY: 182 });
  expect(model.snapshot().viewportRow).toBe(750);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
  expect(onReturnFocus).not.toHaveBeenCalled();
});

it("ends a normal drag on blur or hide without reverting output or stealing focus", async () => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown");
  expect(input.getAttribute("data-dragging")).toBe("true");
  await act(async () => outside.focus());
  expect(input.hasAttribute("data-dragging")).toBe(false);
  expect(model.snapshot().viewportRow).toBe(500);
  expect(onBusy).toHaveBeenLastCalledWith(false);
  await pointer(input, "pointermove", { clientY: 182 });
  expect(model.snapshot().viewportRow).toBe(500);
  await pointer(input, "pointerdown", { clientY: 141 });
  expect(input.getAttribute("data-dragging")).toBe("true");
  expect(model.snapshot().viewportRow).toBe(750);
  await render(false);
  expect(input.hasAttribute("data-dragging")).toBe(false);
  expect(host.querySelector(".terminal-navigation")).toBeNull();
  expect(model.snapshot().viewportRow).toBe(750);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
  expect(onReturnFocus).not.toHaveBeenCalled();
  expect(onBusy).toHaveBeenLastCalledWith(false);
});

it("cancels a normal drag when the pane is resized instead of using stale track geometry", async () => {
  const original = globalThis.ResizeObserver;
  let onResize = () => {};
  const disconnect = vi.fn();
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) { onResize = () => callback([], this); }
    observe() {}
    unobserve() {}
    disconnect = disconnect;
  };
  try {
    await render(); const input = preparePointer();
    await pointer(input, "pointerdown");
    expect(model.snapshot().viewportRow).toBe(500);
    const surface = host.querySelector<HTMLElement>("[data-terminal-navigation]")!;
    vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({ top: 0, left: 0, width: 800, height: 300, right: 800, bottom: 300, x: 0, y: 0, toJSON: () => ({}) });
    await act(async () => onResize());
    expect(input.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(input.hasAttribute("data-dragging")).toBe(false);
    await pointer(input, "pointermove", { clientY: 141 });
    await pointer(input, "pointerup", { clientY: 141 });
    expect(model.snapshot().viewportRow).toBe(500);
    expect(model.api.commitPeek).not.toHaveBeenCalled();
    await render(false);
    expect(disconnect).toHaveBeenCalled();
  } finally {
    globalThis.ResizeObserver = original;
  }
});

it("ends a normal drag when the terminal row count changes", async () => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown");
  await act(async () => model.update({ rows: 20 }));
  expect(input.releasePointerCapture).toHaveBeenCalledWith(7);
  expect(input.hasAttribute("data-dragging")).toBe(false);
  await pointer(input, "pointermove", { clientY: 141 });
  await pointer(input, "pointerup", { clientY: 141 });
  expect(model.snapshot().viewportRow).toBe(500);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("drags with optional Alt preview, preserves its mode, and commits only on release", async () => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown", { altKey: true });
  expect(input.getAttribute("data-dragging")).toBe("true");
  expect(model.snapshot().peek?.line).toBe(500); expect(onFocus).toHaveBeenCalledTimes(1);
  // Releasing Alt during the captured gesture must not change to direct scrolling.
  await pointer(input, "pointermove", { clientX: 200, clientY: 120 });
  expect(model.snapshot().peek?.line).toBe(622);
  await pointer(input, "pointermove", { clientX: 116, clientY: 140 });
  expect(model.snapshot().peek?.line).toBe(652); expect(host.textContent).toContain("4× finer");
  expect(model.snapshot().viewportRow).toBe(1000); expect(model.api.commitPeek).not.toHaveBeenCalled();
  await pointer(input, "pointerup", { clientX: 116, clientY: 140 });
  expect(input.hasAttribute("data-dragging")).toBe(false);
  expect(model.api.commitPeek).toHaveBeenCalledTimes(1); expect(model.snapshot().viewportRow).toBe(652);
  expect(model.api.scrollToRatio).not.toHaveBeenCalled();
  expect(input.releasePointerCapture).toHaveBeenCalledWith(7); expect(hostPointer).not.toHaveBeenCalled();
});

it.each(["pointercancel", "lostpointercapture"])("cancels %s without jumping or returning focus", async (eventName) => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown", { altKey: true });
  expect(input.getAttribute("data-dragging")).toBe("true");
  await pointer(input, eventName);
  expect(input.hasAttribute("data-dragging")).toBe(false);
  expect(model.snapshot().peek).toBeNull(); expect(model.snapshot().viewportRow).toBe(1000);
  expect(model.api.commitPeek).not.toHaveBeenCalled(); expect(onReturnFocus).not.toHaveBeenCalled();
  await pointer(input, "pointerup"); expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("ignores secondary pointers and cancels safely when capture is unavailable", async () => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown", { isPrimary: false });
  await pointer(input, "pointerdown", { button: 2 });
  expect(model.api.beginPeek).not.toHaveBeenCalled();
  expect(input.hasAttribute("data-dragging")).toBe(false);
  vi.mocked(input.setPointerCapture).mockImplementation(() => { throw new Error("pointer ended"); });
  await pointer(input, "pointerdown", { altKey: true });
  expect(input.hasAttribute("data-dragging")).toBe(false);
  expect(model.snapshot().peek).toBeNull(); expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it.each(["Tab", "Escape"])("cancels a captured gesture on %s and on an externally closed preview", async (cancelKey) => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown", { altKey: true });
  expect(input.getAttribute("data-dragging")).toBe("true");
  await key(input, cancelKey);
  expect(input.hasAttribute("data-dragging")).toBe(false);
  expect(input.releasePointerCapture).toHaveBeenCalledWith(7); expect(model.snapshot().peek).toBeNull();
  await pointer(input, "pointerup"); expect(model.api.commitPeek).not.toHaveBeenCalled();
  await pointer(input, "pointerdown", { altKey: true });
  await act(async () => model.update({ peek: null, notice: "Preview closed because the terminal size changed." }));
  expect(input.hasAttribute("data-dragging")).toBe(false);
  await pointer(input, "pointerup"); expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("provides Latest and reading-place actions without issuing or staging commands", async () => {
  model = fixture({ viewportRow: 400, atBottom: false, hasNewOutput: true });
  await render(); await click("↓ Latest · new");
  expect(model.api.latest).toHaveBeenCalledTimes(1); expect(model.api.jumpCommand).not.toHaveBeenCalled();
  expect(button("↓ Latest")).toBeUndefined();
  await click("← Reading place"); expect(model.api.back).toHaveBeenCalledTimes(1);
  expect(hostMouse).not.toHaveBeenCalled();
});

it("keeps real focus after Latest and Reading place remove their own buttons", async () => {
  localStorage.setItem(HELP_KEY, "1");
  model = fixture({ viewportRow: 400, atBottom: false });
  model.api.back.mockImplementation(() => model.update({ canGoBack: false, viewportRow: 400, atBottom: false }));
  await render();
  await act(async () => button("↓ Latest").focus());
  await click("↓ Latest");
  expect(document.activeElement).toBe(rail());
  expect(onBusy).toHaveBeenLastCalledWith(true);
  await act(async () => outside.focus());
  expect(onBusy).toHaveBeenLastCalledWith(false);
  await act(async () => button("← Reading place").focus());
  await click("← Reading place");
  expect(document.activeElement).toBe(rail());
  await key(rail(), "Escape");
  expect(onReturnFocus).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(outside);
  expect(onBusy).toHaveBeenLastCalledWith(false);
});

it("clears stale busy focus when output updates remove a focused conditional control", async () => {
  localStorage.setItem(HELP_KEY, "1");
  model = fixture({ viewportRow: 400, atBottom: false });
  await render(); await act(async () => button("↓ Latest").focus());
  expect(onBusy).toHaveBeenLastCalledWith(true);
  await act(async () => model.update({ viewportRow: 1000, atBottom: true }));
  expect(button("↓ Latest")).toBeUndefined();
  expect(onBusy).toHaveBeenLastCalledWith(false);
  expect(onReturnFocus).not.toHaveBeenCalled();
});

it("only offers real retained command landmarks, filters locally, and shows known failures", async () => {
  model = fixture({ viewportRow: 600, commands: [
    { id: 1, line: 100, label: "pnpm test", exitCode: 1, at: 1, endLine: null, outputRows: null, durationMs: null },
    { id: 2, line: 500, label: "<img src=x> literal label", exitCode: null, at: 2, endLine: null, outputRows: null, durationMs: null },
    { id: 3, line: 800, label: "pnpm build", exitCode: 0, at: 3, endLine: null, outputRows: null, durationMs: null },
  ], currentCommandId: 2 });
  await render(); await click("Commands ⌄");
  expect(host.textContent).toContain("exit 1"); expect(host.textContent).not.toContain("exit 0");
  expect(host.querySelector("img")).toBeNull();
  expect(host.querySelector('[aria-current="location"]')?.textContent).toBe("<img src=x> literal label");
  const input = host.querySelector<HTMLInputElement>('input[type="search"]')!;
  expect(document.activeElement).toBe(input);
  await setInput(input, "build");
  expect(host.querySelectorAll(".terminal-navigation-command")).toHaveLength(1);
  await click("pnpm build");
  expect(model.api.jumpCommand).toHaveBeenCalledExactlyOnceWith(3);
  expect(document.activeElement).toBe(button("Commands ⌄"));
  expect(host.querySelector('[aria-label="Command output"]')).toBeNull();
  await click("Previous command output"); await click("Next command output");
  expect(model.api.adjacentCommand.mock.calls).toEqual([[-1], [1]]);
});

it("caps the picker to 200 landmarks and offers none for restored output without tracked starts", async () => {
  await render(); expect(button("Commands ⌄")).toBeUndefined();
  await act(async () => model.update({ commands: Array.from({ length: 250 }, (_, id) => ({ id, line: id * 3, label: `command ${id}`, exitCode: null, at: id, endLine: null, outputRows: null, durationMs: null })) }));
  await click("Commands ⌄");
  expect(host.querySelectorAll(".terminal-navigation-command")).toHaveLength(200);
  expect(button("command 0")).toBeUndefined(); expect(button("command 249")).toBeDefined();
});

it("contains control keys and pointer events but lets wheel events outside the rail pass through", async () => {
  await render(); await click("Output navigation help"); const help = button("Close navigation help");
  await pointer(help, "pointerdown");
  await act(async () => {
    help.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    help.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    help.dispatchEvent(new KeyboardEvent("keyup", { key: "k", bubbles: true }));
  });
  await key(help, "k", { metaKey: true });
  expect(hostKey).not.toHaveBeenCalled(); expect(hostPointer).not.toHaveBeenCalled();
  expect(hostMouse).not.toHaveBeenCalled(); expect(hostContext).not.toHaveBeenCalled();
  const event = await wheel(help, { deltaY: 120 });
  expect(event.defaultPrevented).toBe(false); expect(hostWheel).toHaveBeenCalledTimes(1);
});

it("scrolls wheel input over the rail with pixel accumulation, line units, and page units", async () => {
  model = fixture({ viewportRow: 500, atBottom: false });
  await render(); const input = rail();
  const surface = host.querySelector<HTMLElement>("[data-terminal-navigation]")!;
  vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({ top: 0, left: 0, width: 800, height: 300, right: 800, bottom: 300, x: 0, y: 0, toJSON: () => ({}) });
  const fraction = await wheel(input, { deltaMode: 0, deltaY: 4 });
  expect(fraction.defaultPrevented).toBe(true);
  expect(model.snapshot().viewportRow).toBe(500);
  await wheel(input, { deltaMode: 0, deltaY: 6 });
  expect(model.snapshot().viewportRow).toBe(501);
  await wheel(input, { deltaMode: 1, deltaY: 3 });
  expect(model.snapshot().viewportRow).toBe(504);
  await wheel(input, { deltaMode: 2, deltaY: -1 });
  expect(model.snapshot().viewportRow).toBe(474);
  expect(model.api.scrollBy.mock.calls).toEqual([[1], [3], [-30]]);
  expect(model.api.beginPeek).not.toHaveBeenCalled();
  expect(model.api.commitPeek).not.toHaveBeenCalled();
  expect(hostWheel).not.toHaveBeenCalled();
});

it("leaves pinch zoom and horizontal wheel input untouched on the rail", async () => {
  model = fixture({ viewportRow: 500, atBottom: false });
  await render(); const input = rail();
  for (const options of [{ ctrlKey: true, deltaY: 10 }, { metaKey: true, deltaY: 10 }, { deltaX: 20, deltaY: 0 }, { deltaX: 20, deltaY: 5 }, { deltaY: 0 }]) {
    const event = await wheel(input, options);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(model.api.scrollBy).not.toHaveBeenCalled();
  expect(model.snapshot().viewportRow).toBe(500);
});

it("wheel scrolling ends a captured preview without committing it", async () => {
  model = fixture({ viewportRow: 500, atBottom: false });
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown", { altKey: true });
  await pointer(input, "pointermove", { clientY: 141 });
  expect(model.snapshot().peek?.line).toBe(750);
  const event = await wheel(input, { deltaMode: 1, deltaY: -3 });
  expect(event.defaultPrevented).toBe(true);
  expect(model.snapshot().peek).toBeNull();
  expect(model.snapshot().viewportRow).toBe(497);
  expect(input.releasePointerCapture).toHaveBeenCalledWith(7);
  expect(input.hasAttribute("data-dragging")).toBe(false);
  await pointer(input, "pointerup", { clientY: 141 });
  expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("cancels and clears busy when inactive or disabled without moving external focus", async () => {
  await render(); const input = preparePointer(); await pointer(input, "pointerdown", { altKey: true });
  expect(input.getAttribute("data-dragging")).toBe("true");
  await act(async () => outside.focus());
  expect(input.hasAttribute("data-dragging")).toBe(false);
  expect(model.snapshot().peek).toBeNull(); expect(onBusy).toHaveBeenLastCalledWith(false);
  await click("Output navigation help"); await render(false);
  expect(host.querySelector(".terminal-navigation")).toBeNull();
  expect(onBusy).toHaveBeenLastCalledWith(false); expect(onReturnFocus).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(outside);
  await render(); expect(host.querySelector('[aria-label="How to navigate terminal output"]')).toBeNull();
  await act(async () => model.update({ enabled: false }));
  expect(host.querySelector(".terminal-navigation")).toBeNull();
  expect(onBusy).toHaveBeenLastCalledWith(false); expect(onReturnFocus).not.toHaveBeenCalled();
});

it("unsubscribes, releases capture, and cancels on unmount without focus theft", async () => {
  await render(); const input = preparePointer(); await pointer(input, "pointerdown", { altKey: true });
  expect(input.getAttribute("data-dragging")).toBe("true");
  onFocus.mockClear();
  await act(async () => root.unmount()); mounted = false;
  expect(model.listeners.size).toBe(0); expect(model.snapshot().peek).toBeNull();
  expect(input.releasePointerCapture).toHaveBeenCalledWith(7);
  expect(input.hasAttribute("data-dragging")).toBe(false);
  expect(onBusy).toHaveBeenLastCalledWith(false); expect(onReturnFocus).not.toHaveBeenCalled(); expect(onFocus).not.toHaveBeenCalled();
});

it("explains expired previews and displays dismissible inline notices", async () => {
  await render();
  await act(async () => model.update({ notice: "Reading place expired.", peek: { line: 0, ratio: 0, spanRows: 1000, lines: ["stale secret"], expired: true } }));
  expect(host.textContent).toContain("This output is no longer retained"); expect(host.textContent).not.toContain("stale secret");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Reading place expired");
  await click("Dismiss navigation notice"); expect(model.api.clearNotice).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[role="status"]')).toBeNull();
});

it("shows what each finished command printed and jumps to where its output ends", async () => {
  model = fixture({ viewportRow: 600, commands: [
    { id: 1, line: 100, label: "pnpm test", exitCode: 1, at: 1, endLine: 142, outputRows: 42, durationMs: 2_400 },
    { id: 2, line: 500, label: "tail -f app.log", exitCode: null, at: 2, endLine: null, outputRows: null, durationMs: null },
  ], currentCommandId: 1 });
  await render(); await click("Commands ⌄");
  const rows = [...host.querySelectorAll(".terminal-navigation-command-row")].map((row) => row.textContent);
  expect(rows).toEqual(["tail -f app.log", "pnpm testexit 142 lines · 2.4sEndCopyAsk"]);
  expect(button("Jump to end of output: tail -f app.log")).toBeUndefined();
  await click("Jump to end of output: pnpm test");
  expect(model.api.jumpCommandEnd).toHaveBeenCalledExactlyOnceWith(1);
  expect(model.api.jumpCommand).not.toHaveBeenCalled();
});

it("copies a finished command with its output and opens Ask Glyph on a failed one", async () => {
  model = fixture({ viewportRow: 600, commands: [
    { id: 1, line: 100, label: "pnpm test", exitCode: 1, at: 1, endLine: 142, outputRows: 42, durationMs: 2_400 },
    { id: 2, line: 300, label: "pnpm build", exitCode: 0, at: 2, endLine: 320, outputRows: 20, durationMs: 900 },
    { id: 3, line: 500, label: "tail -f app.log", exitCode: null, at: 3, endLine: null, outputRows: null, durationMs: null },
  ] });
  model.api.commandOutput.mockImplementation((id: number) => id === 1
    ? { label: "pnpm test", output: "FAIL router.test.ts", exitCode: 1, at: 1, truncated: false }
    : id === 2 ? { label: "pnpm build", output: "built 3 files", exitCode: 0, at: 2, truncated: true } : null);
  await render(); await click("Commands ⌄");
  // A running command has no output yet; only a failure offers Ask.
  expect(button("Copy command and output: tail -f app.log")).toBeUndefined();
  expect(button("Ask Glyph about: tail -f app.log")).toBeUndefined();
  expect(button("Ask Glyph about: pnpm build")).toBeUndefined();

  await click("Copy command and output: pnpm build");
  expect(clipboard.writeText).toHaveBeenCalledExactlyOnceWith("$ pnpm build\nbuilt 3 files\n… (output shortened)");
  expect(toast).toHaveBeenCalledExactlyOnceWith({ title: "Command and the first part of its output copied", variant: "info" });
  expect(host.querySelector('input[type="search"]')).not.toBeNull();

  clipboard.writeText.mockRejectedValueOnce(new Error("denied"));
  await click("Copy command and output: pnpm test");
  expect(clipboard.writeText).toHaveBeenLastCalledWith("$ pnpm test\nFAIL router.test.ts");
  expect(toast).toHaveBeenLastCalledWith({ title: "Could not copy", variant: "error" });

  await click("Ask Glyph about: pnpm test");
  expect(investigateCommand).toHaveBeenCalledExactlyOnceWith({ command: "pnpm test", output: "FAIL router.test.ts", exitCode: 1, at: 1 });
  expect(host.querySelector('input[type="search"]')).toBeNull();
  expect(document.activeElement).toBe(button("Commands ⌄"));
  expect(model.api.jumpCommand).not.toHaveBeenCalled();
});

it("says when a command's output has left scrollback instead of copying or asking", async () => {
  model = fixture({ viewportRow: 600, commands: [
    { id: 1, line: 100, label: "pnpm test", exitCode: 1, at: 1, endLine: 142, outputRows: 42, durationMs: 2_400 },
  ] });
  await render(); await click("Commands ⌄");
  await click("Copy command and output: pnpm test");
  await click("Ask Glyph about: pnpm test");
  expect(clipboard.writeText).not.toHaveBeenCalled();
  expect(investigateCommand).not.toHaveBeenCalled();
  expect(toast.mock.calls.map(([options]) => options.title)).toEqual(["That output is no longer retained", "That output is no longer retained"]);
});

it("summarises output size and duration compactly", () => {
  expect(commandSummary({ outputRows: null, durationMs: null })).toBe("");
  expect(commandSummary({ outputRows: 1, durationMs: 400 })).toBe("1 line · 0.4s");
  expect(commandSummary({ outputRows: 1200, durationMs: 42_000 })).toBe(`${(1200).toLocaleString()} lines · 42s`);
  expect(commandSummary({ outputRows: 0, durationMs: 125_000 })).toBe("0 lines · 2m 5s");
});

const observed = (id: number, command: string | undefined, exitCode: number | null, at = id) =>
  ({ id, line: id * 10, label: command ?? "[sensitive command]", ...(command ? { command } : {}), exitCode, at, endLine: null, outputRows: null, durationMs: null });

it("builds workflow steps only from successful commands with exact text, oldest first", () => {
  expect(observedWorkflowSteps([
    observed(3, "pnpm build", 0), observed(1, "pnpm install", 0), observed(2, "pnpm install", 0),
    observed(4, "pnpm test", 1), observed(5, undefined, 0), observed(6, "tail -f log", null), observed(7, "pnpm build", 0, 0.5),
  ])).toEqual(["pnpm build", "pnpm install", "pnpm build"]);
  expect(observedWorkflowSteps(Array.from({ length: 30 }, (_, id) => observed(id, `step ${id}`, 0)))).toHaveLength(20);
});

it("offers the filtered successful commands for a reviewed workflow draft and runs nothing", async () => {
  clearWorkflowCaptureRequest();
  model = fixture({ viewportRow: 600, commands: [
    observed(1, "pnpm install", 0), observed(2, "pnpm test", 1), observed(3, "pnpm build", 0), observed(4, undefined, 0),
  ] });
  await render(); await click("Commands ⌄");
  await setInput(host.querySelector<HTMLInputElement>('input[type="search"]')!, "pnpm");
  const save = host.querySelector<HTMLButtonElement>(".terminal-navigation-workflow")!;
  expect(save.textContent).toBe("Save as workflow… 2 commands");
  await act(async () => save.click());
  expect(getWorkflowCaptureRequest()).toMatchObject({ source: "terminal-history", steps: ["pnpm install", "pnpm build"] });
  expect(model.api.jumpCommand).not.toHaveBeenCalled();
  clearWorkflowCaptureRequest();
});
