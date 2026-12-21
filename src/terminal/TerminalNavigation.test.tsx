// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TerminalNavigation } from "./TerminalNavigation";
import type { ScrollNavigationSnapshot, TerminalScrollNavigation } from "./scrollNavigation";

const HELP_KEY = "husk.terminal.scroll-navigation.help-dismissed.v1";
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
  const api = {
    subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => snapshot,
    setActive: vi.fn(),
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
    back: vi.fn(), jumpCommand: vi.fn(), adjacentCommand: vi.fn(),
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
function preparePointer() {
  const input = rail();
  vi.spyOn(input, "getBoundingClientRect").mockReturnValue({ top: 0, left: 190, width: 20, height: 200, right: 210, bottom: 200, x: 190, y: 0, toJSON: () => ({}) });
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

it("previews repeated keyboard steps without moving output until Enter", async () => {
  await render(); const input = rail();
  expect(input.getAttribute("aria-orientation")).toBe("vertical");
  await act(async () => input.focus());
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
  await render(); const input = rail(); await act(async () => input.focus());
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
  await render(); const input = rail(); await act(async () => input.focus());
  await key(input, "PageUp"); const tab = await key(input, "Tab");
  expect(tab.defaultPrevented).toBe(false); expect(model.snapshot().peek).toBeNull();
  await act(async () => outside.focus());
  expect(onBusy).toHaveBeenLastCalledWith(false); expect(hostKey).not.toHaveBeenCalled();
  expect(model.api.commitPeek).not.toHaveBeenCalled(); expect(onReturnFocus).not.toHaveBeenCalled();
});

it("supports native range input changes without resetting the frozen preview span", async () => {
  await render(); const input = rail();
  await setInput(input, "2500");
  await act(async () => model.update({ baseRow: 2_000 }));
  await setInput(input, "5000");
  expect(model.api.beginPeek).toHaveBeenCalledTimes(1);
  expect(model.snapshot().peek?.spanRows).toBe(1000);
  expect(model.snapshot().peek?.line).toBe(500);
  expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("drags with a preview, slows movement when pulled left, and commits only on release", async () => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown");
  expect(model.snapshot().peek?.line).toBe(500); expect(onFocus).toHaveBeenCalledTimes(1);
  await pointer(input, "pointermove", { clientX: 200, clientY: 120 });
  expect(model.snapshot().peek?.line).toBe(600);
  await pointer(input, "pointermove", { clientX: 116, clientY: 140 });
  expect(model.snapshot().peek?.line).toBe(625); expect(host.textContent).toContain("4× finer");
  expect(model.snapshot().viewportRow).toBe(1000); expect(model.api.commitPeek).not.toHaveBeenCalled();
  await pointer(input, "pointerup", { clientX: 116, clientY: 140 });
  expect(model.api.commitPeek).toHaveBeenCalledTimes(1); expect(model.snapshot().viewportRow).toBe(625);
  expect(input.releasePointerCapture).toHaveBeenCalledWith(7); expect(hostPointer).not.toHaveBeenCalled();
});

it.each(["pointercancel", "lostpointercapture"])("cancels %s without jumping or returning focus", async (eventName) => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown"); await pointer(input, eventName);
  expect(model.snapshot().peek).toBeNull(); expect(model.snapshot().viewportRow).toBe(1000);
  expect(model.api.commitPeek).not.toHaveBeenCalled(); expect(onReturnFocus).not.toHaveBeenCalled();
  await pointer(input, "pointerup"); expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("ignores secondary pointers and cancels safely when capture is unavailable", async () => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown", { isPrimary: false });
  await pointer(input, "pointerdown", { button: 2 });
  expect(model.api.beginPeek).not.toHaveBeenCalled();
  vi.mocked(input.setPointerCapture).mockImplementation(() => { throw new Error("pointer ended"); });
  await pointer(input, "pointerdown");
  expect(model.snapshot().peek).toBeNull(); expect(model.api.commitPeek).not.toHaveBeenCalled();
});

it("cancels a captured gesture on Tab and on an externally closed preview", async () => {
  await render(); const input = preparePointer();
  await pointer(input, "pointerdown"); await key(input, "Tab");
  expect(input.releasePointerCapture).toHaveBeenCalledWith(7); expect(model.snapshot().peek).toBeNull();
  await pointer(input, "pointerup"); expect(model.api.commitPeek).not.toHaveBeenCalled();
  await pointer(input, "pointerdown");
  await act(async () => model.update({ peek: null, notice: "Preview closed because the terminal size changed." }));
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
    { id: 1, line: 100, label: "pnpm test", exitCode: 1, at: 1 },
    { id: 2, line: 500, label: "<img src=x> literal label", exitCode: null, at: 2 },
    { id: 3, line: 800, label: "pnpm build", exitCode: 0, at: 3 },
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
  expect(host.querySelector('[aria-label="Jump to command output"]')).toBeNull();
  await click("Previous command output"); await click("Next command output");
  expect(model.api.adjacentCommand.mock.calls).toEqual([[-1], [1]]);
});

it("caps the picker to 200 landmarks and offers none for restored output without tracked starts", async () => {
  await render(); expect(button("Commands ⌄")).toBeUndefined();
  await act(async () => model.update({ commands: Array.from({ length: 250 }, (_, id) => ({ id, line: id * 3, label: `command ${id}`, exitCode: null, at: id })) }));
  await click("Commands ⌄");
  expect(host.querySelectorAll(".terminal-navigation-command")).toHaveLength(200);
  expect(button("command 0")).toBeUndefined(); expect(button("command 249")).toBeDefined();
});

it("contains control keys and pointer events but does not intercept wheel scrolling", async () => {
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
  const wheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 120 });
  await act(async () => rail().dispatchEvent(wheel));
  expect(wheel.defaultPrevented).toBe(false); expect(hostWheel).toHaveBeenCalledTimes(1);
});

it("cancels and clears busy when inactive or disabled without moving external focus", async () => {
  await render(); const input = preparePointer(); await pointer(input, "pointerdown");
  await act(async () => outside.focus());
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
  await render(); const input = preparePointer(); await pointer(input, "pointerdown");
  onFocus.mockClear();
  await act(async () => root.unmount()); mounted = false;
  expect(model.listeners.size).toBe(0); expect(model.snapshot().peek).toBeNull();
  expect(input.releasePointerCapture).toHaveBeenCalledWith(7);
  expect(onBusy).toHaveBeenLastCalledWith(false); expect(onReturnFocus).not.toHaveBeenCalled(); expect(onFocus).not.toHaveBeenCalled();
});

it("explains expired previews and displays dismissible inline notices", async () => {
  model = fixture({ notice: "Reading place expired.", peek: { line: 0, ratio: 0, spanRows: 1000, lines: ["stale secret"], expired: true } });
  await render();
  expect(host.textContent).toContain("This output is no longer retained"); expect(host.textContent).not.toContain("stale secret");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Reading place expired");
  await click("Dismiss navigation notice"); expect(model.api.clearNotice).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[role="status"]')).toBeNull();
});
