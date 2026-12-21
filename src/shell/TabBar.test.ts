// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TabBar } from "./TabBar";

let container: HTMLDivElement;
let root: Root;

function tabBarProps(overrides: Partial<ComponentProps<typeof TabBar>> = {}): ComponentProps<typeof TabBar> {
  return {
    termTabs: [{ id: 1, title: "Terminal 1", root: { kind: "leaf", id: 1 }, focused: 1 }],
    openFiles: [],
    active: { kind: "term", id: 1 },
    onSelectTerm: vi.fn(),
    onSelectFile: vi.fn(),
    onCloseTerm: vi.fn(),
    onCloseFile: vi.fn(),
    onNewTerm: vi.fn(),
    onRenameTerm: vi.fn(),
    onSetTabColor: vi.fn(),
    onPinTerm: vi.fn(),
    onUnpinTerm: vi.fn(),
    onPinFile: vi.fn(),
    onUnpinFile: vi.fn(),
    onMoveTerm: vi.fn(),
    onMoveFile: vi.fn(),
    settingsOpen: false,
    onSelectSettings: vi.fn(),
    onCloseSettings: vi.fn(),
    onSelectAi: vi.fn(),
    onCloseAi: vi.fn(),
    aiOpen: false,
    onPinAi: vi.fn(),
    onUnpinAi: vi.fn(),
    aiPinned: false,
    ...overrides,
  };
}

function crowdedTabBarProps(overrides: Partial<ComponentProps<typeof TabBar>> = {}): ComponentProps<typeof TabBar> {
  return tabBarProps({
    termTabs: Array.from({ length: 20 }, (_, index) => ({
      id: index + 1,
      title: `Long-running terminal ${index + 1}`,
      root: { kind: "leaf" as const, id: index + 1 },
      focused: index + 1,
    })),
    settingsOpen: true,
    aiOpen: true,
    ...overrides,
  });
}

function mockTabGeometry(bounds: { stripLeft: number; stripRight: number; tabLeft: number; tabRight: number }) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const isStrip = this.classList.contains("husk-tab-strip");
    const left = isStrip ? bounds.stripLeft : bounds.tabLeft;
    const right = isStrip ? bounds.stripRight : bounds.tabRight;
    return { x: left, y: 0, left, right, top: 0, bottom: 24, width: right - left, height: 24, toJSON: () => ({}) };
  });
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("opens a new terminal without passing the click event as its working directory", async () => {
  // Like useTerminalTabs.addTab, this callback accepts an optional cwd even
  // though TabBar exposes it as a zero-argument action.
  const onNewTerm = vi.fn<(initialCwd?: string) => void>();
  await act(async () => root.render(createElement(TabBar, tabBarProps({ onNewTerm }))));

  const button = container.querySelector<HTMLButtonElement>('button[title="New tab"]');
  expect(button).not.toBeNull();
  await act(async () => button!.click());

  expect(onNewTerm).toHaveBeenCalledOnce();
  expect(onNewTerm.mock.calls.map((args) => args.length)).toEqual([0]);
});

it("reserves the new-tab button outside the scrolling tabs even with Settings and Husk open", async () => {
  const props = crowdedTabBarProps();
  await act(async () => root.render(createElement(TabBar, props)));

  const bar = container.querySelector<HTMLElement>(".husk-tab-bar")!;
  const strip = container.querySelector<HTMLElement>(".husk-tab-strip")!;
  const button = container.querySelector<HTMLButtonElement>('button[aria-label="New terminal tab"]')!;
  expect(bar).not.toBeNull();
  expect(strip).not.toBeNull();
  expect(button).not.toBeNull();
  expect(strip.querySelectorAll(".husk-tab-chip")).toHaveLength(22);
  expect(bar.contains(button)).toBe(true);
  expect(strip.contains(button)).toBe(false);
  expect(button.classList.contains("sticky")).toBe(false);
  expect(button.classList.contains("shrink-0")).toBe(true);
  expect(button.classList.contains("p-0")).toBe(true);

  await act(async () => button.click());
  expect(props.onNewTerm).toHaveBeenCalledExactlyOnceWith();
  expect(props.onSelectTerm).not.toHaveBeenCalled();
  expect(props.onSelectSettings).not.toHaveBeenCalled();
});

it("reveals a clipped last tab using the viewport bounds rather than space for an overlapping plus", async () => {
  mockTabGeometry({ stripLeft: 100, stripRight: 400, tabLeft: 330, tabRight: 442 });
  await act(async () => root.render(createElement(TabBar, crowdedTabBarProps({ active: { kind: "ai" } }))));

  const strip = container.querySelector<HTMLElement>(".husk-tab-strip")!;
  expect(strip.scrollLeft).toBe(50);
});

it("reveals an earlier selected tab without scrolling any ancestor", async () => {
  const bounds = { stripLeft: 100, stripRight: 400, tabLeft: 200, tabRight: 312 };
  mockTabGeometry(bounds);
  const props = crowdedTabBarProps({ active: { kind: "ai" } });
  await act(async () => root.render(createElement(TabBar, props)));

  const strip = container.querySelector<HTMLElement>(".husk-tab-strip")!;
  strip.scrollLeft = 200;
  container.scrollTop = 48;
  bounds.tabLeft = 80;
  bounds.tabRight = 192;
  await act(async () => root.render(createElement(TabBar, { ...props, active: { kind: "term", id: 1 } })));

  expect(strip.scrollLeft).toBe(172);
  expect(container.scrollTop).toBe(48);
});

it("does not scroll an already visible tab to reserve a second new-tab button width", async () => {
  mockTabGeometry({ stripLeft: 100, stripRight: 400, tabLeft: 278, tabRight: 390 });
  await act(async () => root.render(createElement(TabBar, crowdedTabBarProps({ active: { kind: "settings" } }))));

  expect(container.querySelector<HTMLElement>(".husk-tab-strip")!.scrollLeft).toBe(0);
});

it("keeps the active tab visible when the strip narrows and disconnects its resize observer", async () => {
  const bounds = { stripLeft: 100, stripRight: 400, tabLeft: 278, tabRight: 390 };
  mockTabGeometry(bounds);
  let resize: ResizeObserverCallback | undefined;
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) { resize = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  await act(async () => root.render(createElement(TabBar, crowdedTabBarProps({ active: { kind: "settings" } }))));

  const strip = container.querySelector<HTMLElement>(".husk-tab-strip")!;
  expect(observe).toHaveBeenCalledWith(strip);
  expect(strip.scrollLeft).toBe(0);
  bounds.stripRight = 340;
  await act(async () => resize!([], {} as ResizeObserver));
  expect(strip.scrollLeft).toBe(58);

  await act(async () => root.render(null));
  expect(disconnect).toHaveBeenCalledOnce();
});

it("keeps vertical-wheel navigation on the overflowing tab viewport", async () => {
  await act(async () => root.render(createElement(TabBar, crowdedTabBarProps())));
  const strip = container.querySelector<HTMLElement>(".husk-tab-strip")!;
  Object.defineProperties(strip, {
    clientWidth: { value: 300, configurable: true },
    scrollWidth: { value: 2400, configurable: true },
  });

  const wheel = new WheelEvent("wheel", { deltaY: 80, bubbles: true, cancelable: true });
  strip.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(true);
  expect(strip.scrollLeft).toBe(80);

  Object.defineProperty(strip, "scrollWidth", { value: 300, configurable: true });
  const noOverflowWheel = new WheelEvent("wheel", { deltaY: 80, bubbles: true, cancelable: true });
  strip.dispatchEvent(noOverflowWheel);
  expect(noOverflowWheel.defaultPrevented).toBe(false);
  expect(strip.scrollLeft).toBe(80);
});
