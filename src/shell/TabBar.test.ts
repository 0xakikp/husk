// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TabBar } from "./TabBar";
import { visualTabOrder } from "./tabOrder";
import { completeTerminalStatusCommand, disposeTerminalStatus, initializeTerminalStatus, observeTerminalStatusScope, startTerminalStatusCommand } from "../terminal/statusBarState";
import { clearState, markDeleted, markModified, markNew, markSaved } from "../editor/dirtyStore";
import { openUrl } from "@tauri-apps/plugin-opener";
import { keepPreview, setPresentation, type Preview } from "../browser/previewStore";
import { FILL } from "../browser/viewport";
import { BRAND } from "../brand/brand";
import { CommandCenterContext, commandCenterShortcut } from "./menuShortcuts";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(async () => undefined) }));
vi.mock("../browser/previewStore", async (importOriginal) => ({
  ...await importOriginal<typeof import("../browser/previewStore")>(),
  keepPreview: vi.fn(),
  setPresentation: vi.fn(),
}));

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
  vi.restoreAllMocks();
});

it("lets the tab strip menu reach a hidden tab without creating a terminal", async () => {
  const props = crowdedTabBarProps();
  await act(async () => root.render(createElement(TabBar, props)));
  const strip = container.querySelector(".husk-tab-new")!;
  await act(async () => strip.dispatchEvent(new MouseEvent("contextmenu", {
    bubbles: true, cancelable: true, clientX: window.innerWidth, clientY: window.innerHeight,
  })));
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  expect(parseFloat(menu.style.left)).toBeLessThan(window.innerWidth);
  const last = [...menu.querySelectorAll("button")].find(button => button.textContent === "Long-running terminal 20")!;
  await act(async () => last.click());
  expect(props.onSelectTerm).toHaveBeenCalledExactlyOnceWith(20);
  expect(props.onNewTerm).not.toHaveBeenCalled();
  expect(document.querySelector('[role="menu"]')).toBeNull();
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
  // 42px cut off, plus the 20px edge fade it stops clear of.
  expect(strip.scrollLeft).toBe(62);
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

  expect(strip.scrollLeft).toBe(160);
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
  const callbacks: ResizeObserverCallback[] = [];
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) { callbacks.push(callback); }
    observe = observe;
    disconnect = disconnect;
  });
  const resize = (entries: ResizeObserverEntry[], observer: ResizeObserver) => { for (const callback of callbacks) callback(entries, observer); };
  await act(async () => root.render(createElement(TabBar, crowdedTabBarProps({ active: { kind: "settings" } }))));

  const strip = container.querySelector<HTMLElement>(".husk-tab-strip")!;
  expect(observe).toHaveBeenCalledWith(strip);
  expect(strip.scrollLeft).toBe(0);
  bounds.stripRight = 340;
  await act(async () => resize([], {} as ResizeObserver));
  expect(strip.scrollLeft).toBe(70);

  // Every observer (the reveal's, and the overflow measurement's) is let go.
  await act(async () => root.render(null));
  expect(disconnect).toHaveBeenCalledTimes(callbacks.length);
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

it("navigates labeled tabs without activating terminals until Enter or Space is pressed", async () => {
  const props = crowdedTabBarProps();
  await act(async () => root.render(createElement(TabBar, props)));
  const list = container.querySelector('[role="tablist"]')!;
  expect(list.getAttribute("aria-label")).toBe("Workspace tabs");
  const tabs = Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]'));
  const lastTab = tabs[tabs.length - 1];
  expect(tabs).toHaveLength(22);
  expect(tabs[0].getAttribute("aria-selected")).toBe("true");
  expect(tabs[0].tabIndex).toBe(0);
  expect(tabs[1].tabIndex).toBe(-1);
  tabs[0].focus();
  await act(async () => tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })));
  expect(document.activeElement).toBe(tabs[1]);
  expect(tabs[1].tabIndex).toBe(0);
  expect(tabs[0].tabIndex).toBe(-1);
  expect(props.onSelectTerm).not.toHaveBeenCalled();
  await act(async () => tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true })));
  expect(document.activeElement).toBe(lastTab);
  expect(props.onSelectAi).not.toHaveBeenCalled();
  await act(async () => lastTab.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true })));
  expect(document.activeElement).toBe(tabs[0]);
  await act(async () => tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true })));
  expect(document.activeElement).toBe(lastTab);
  await act(async () => lastTab.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  expect(props.onSelectAi).toHaveBeenCalledOnce();
  expect(props.onSelectTerm).not.toHaveBeenCalled();
});

it.each([1, 3, 6, 10])("keeps the selected tab keyboard-reachable among %i mixed tabs", async (count) => {
  const hasFileAndAsk = count >= 3;
  const settingsOpen = count >= 6;
  const terminals = count - (hasFileAndAsk ? 2 : 0) - Number(settingsOpen);
  const longTitle = "Development shell for the local integration workspace";
  const fileName = "WorkspaceIntegrationConfiguration.tsx";
  const props = tabBarProps({
    termTabs: crowdedTabBarProps().termTabs.slice(0, terminals).map((tab) => ({ ...tab, title: longTitle })),
    openFiles: hasFileAndAsk ? [{ path: "/fixture/" + fileName, name: fileName }] : [],
    settingsOpen,
    aiOpen: hasFileAndAsk,
    active: hasFileAndAsk ? { kind: "ai" } : { kind: "term", id: 1 },
  });
  await act(async () => root.render(createElement(TabBar, props)));
  const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')];
  expect(tabs).toHaveLength(count);
  expect(tabs.filter((tab) => tab.tabIndex === 0)).toEqual(tabs.filter((tab) => tab.getAttribute("aria-selected") === "true"));
  expect(tabs.find((tab) => tab.tabIndex === 0)?.getAttribute("aria-label")).toBe(hasFileAndAsk ? BRAND.ask : longTitle);
  if (hasFileAndAsk) expect(tabs.some((tab) => tab.getAttribute("aria-label") === fileName)).toBe(true);
});

it("keeps a tab stop when the active auxiliary view does not own a workspace tab", async () => {
  await act(async () => root.render(createElement(TabBar, tabBarProps({ active: { kind: "git-graph" } }))));
  const tab = container.querySelector<HTMLElement>('[role="tab"]')!;
  expect(tab.tabIndex).toBe(0);
  expect(tab.getAttribute("aria-selected")).toBe("false");
});

it("activates tabs with Enter or Space and closes only closable tabs with Delete", async () => {
  const props = crowdedTabBarProps();
  await act(async () => root.render(createElement(TabBar, props)));
  const tab = container.querySelector<HTMLElement>('[role="tab"]')!;
  for (const key of ["Enter", " "]) {
    await act(async () => tab.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
  }
  expect(props.onSelectTerm).toHaveBeenCalledTimes(2);
  await act(async () => tab.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true })));
  expect(props.onCloseTerm).toHaveBeenCalledExactlyOnceWith(1);
  await act(async () => root.render(createElement(TabBar, tabBarProps())));
  const onlyTab = container.querySelector<HTMLElement>('[role="tab"]')!;
  const event = new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true });
  onlyTab.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
});

it("uses a real close button and does not activate or rename a tab when closing it", async () => {
  const props = crowdedTabBarProps();
  await act(async () => root.render(createElement(TabBar, props)));
  const tabs = Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]'));
  // Close is the tab's sibling inside its chip, never a control nested in the
  // tab: an accessibility press on the tab must select it, not close it.
  for (const tab of tabs) expect(tab.querySelector("button, [role='button'], input, a[href]")).toBeNull();
  const chip = (tab: HTMLElement) => tab.closest<HTMLElement>(".husk-tab-chip")!;
  expect(chip(tabs[0]).getAttribute("role")).toBe("presentation");
  // Each close button names its tab for assistive technology.
  const button = chip(tabs[0]).querySelector<HTMLButtonElement>('[aria-label="Close Long-running terminal 1"]')!;
  expect(button.tagName).toBe("BUTTON");
  expect(button.tabIndex).toBe(0);
  expect(chip(tabs[1]).querySelector<HTMLButtonElement>('[aria-label="Close Long-running terminal 2"]')!.tabIndex).toBe(-1);
  await act(async () => tabs[1].click());
  expect(props.onSelectTerm).toHaveBeenCalledOnce();
  expect(props.onCloseTerm).not.toHaveBeenCalled();
  vi.mocked(props.onSelectTerm).mockClear();
  await act(async () => { button.click(); button.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); });
  expect(props.onCloseTerm).toHaveBeenCalledExactlyOnceWith(1);
  expect(props.onSelectTerm).not.toHaveBeenCalled();
  expect(container.querySelector('[aria-label="Rename terminal tab"]')).toBeNull();
});

it("preserves pinned tabs, saved color identities, file paths, and double-click rename", async () => {
  const props = tabBarProps({
    termTabs: [{ id: 1, title: "Production", pinned: true, color: "border-l-amber-500", root: { kind: "leaf", id: 1 }, focused: 1 }],
    openFiles: [{ path: "/workspace/src/index.ts", name: "index.ts" }],
  });
  await act(async () => root.render(createElement(TabBar, props)));
  const tab = container.querySelector<HTMLElement>('[aria-label="Production"]')!;
  const chip = tab.closest<HTMLElement>(".husk-tab-chip")!;
  expect(chip.style.getPropertyValue("--tab-color")).toBe("#f59e0b");
  expect(chip.querySelector(".husk-tab-close")).toBeNull();
  expect(chip.dataset.pinned).toBe("true");
  expect(chip.dataset.closable).toBeUndefined();
  expect(container.querySelector<HTMLElement>('[aria-label="index.ts"]')!.title).toBe("/workspace/src/index.ts");
  await act(async () => tab.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
  const input = container.querySelector<HTMLInputElement>('[aria-label="Rename terminal tab"]')!;
  expect(input.value).toBe("Production");
  // The rename field follows the same width rules as the tab it replaces.
  expect(input.closest<HTMLElement>(".husk-tab-rename")!.dataset.pinned).toBe("true");
  await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  expect(props.onRenameTerm).toHaveBeenCalledExactlyOnceWith(1, "Production");
});

it("shows the pane count in a split terminal tab's label and accessible name", async () => {
  const split = { kind: "split" as const, id: 9, dir: "row" as const, ratio: 0.5, a: { kind: "leaf" as const, id: 1 }, b: { kind: "leaf" as const, id: 2 } };
  await act(async () => root.render(createElement(TabBar, tabBarProps({ termTabs: [{ id: 1, title: "relay", root: split, focused: 2 }] }))));
  const tab = container.querySelector<HTMLElement>('[role="tab"]')!;
  expect(tab.getAttribute("aria-label")).toBe("relay, 2 panes");
  expect(tab.querySelector(".husk-tab-panes")!.textContent).toBe(" · 2");
});

it("offers CORE pane actions only when given, wired to the supplied handlers", async () => {
  await act(async () => root.render(createElement(TabBar, tabBarProps())));
  expect(container.querySelector(".husk-tab-actions")).toBeNull();
  const controls = {
    panes: 1, outlineOpen: false,
    onSplit: vi.fn(), onSwitchPane: vi.fn(), onToggleFocus: vi.fn(), onToggleOutline: vi.fn(),
  };
  await act(async () => root.render(createElement(TabBar, tabBarProps({ paneControls: controls }))));
  const buttons = () => [...container.querySelectorAll<HTMLButtonElement>(".husk-tab-actions button")];
  expect(buttons().map((b) => b.textContent || b.getAttribute("aria-label"))).toEqual(["Split", "Focus", "Session outline"]);
  // "+" stays next to the tabs, before the layout actions.
  const trailing = container.querySelector(".husk-tab-new")!.nextElementSibling!;
  expect(trailing.classList.contains("husk-tab-trailing")).toBe(true);
  expect(trailing.querySelector(".husk-tab-actions")).not.toBeNull();
  await act(async () => buttons().forEach((b) => b.click()));
  expect(controls.onSplit).toHaveBeenCalledOnce();
  expect(controls.onSwitchPane).not.toHaveBeenCalled();
  expect(controls.onToggleFocus).toHaveBeenCalledOnce();
  expect(controls.onToggleOutline).toHaveBeenCalledOnce();
  await act(async () => root.render(createElement(TabBar, tabBarProps({ paneControls: { ...controls, panes: 2, outlineOpen: true } }))));
  // Focus enters Focus Mode, which keeps splits; the Focus bar then offers Exit Focus.
  expect(buttons().map((b) => b.textContent || b.getAttribute("aria-label"))).toEqual(["Switch pane", "Focus", "Session outline"]);
  expect(buttons()[1].hasAttribute("aria-pressed")).toBe(false);
  expect(buttons()[1].getAttribute("aria-keyshortcuts")).toMatch(/^(Meta|Control)\+Shift\+Enter$/);
  expect(buttons()[2].getAttribute("aria-pressed")).toBe("true");
  await act(async () => buttons()[0].click());
  expect(controls.onSwitchPane).toHaveBeenCalledOnce();
});

function chipFor(name: string): HTMLElement {
  return container.querySelector<HTMLElement>(`[role="tab"][aria-label="${name}"]`)!.closest<HTMLElement>(".husk-tab-chip")!;
}

function hover(element: HTMLElement) {
  element.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body }));
}

it("offers a terminal's title on hover only while the tab cuts it off, and a file's path always", async () => {
  await act(async () => root.render(createElement(TabBar, tabBarProps({
    termTabs: [
      { id: 1, title: "relay", root: { kind: "leaf", id: 1 }, focused: 1 },
      { id: 2, title: "a-very-long-working-directory-name", root: { kind: "leaf", id: 2 }, focused: 2 },
    ],
    openFiles: [{ path: "/workspace/src/index.ts", name: "index.ts" }],
  }))));
  const tab = (name: string) => chipFor(name).querySelector<HTMLElement>('[role="tab"]')!;
  const text = (name: string) => chipFor(name).querySelector<HTMLElement>(".husk-tab-label-text")!;
  expect(chipFor("relay").querySelector<HTMLElement>(".husk-tab-label")!.dataset.label).toBe("relay");

  await act(async () => hover(chipFor("relay")));
  expect(tab("relay").hasAttribute("title")).toBe(false);

  const long = "a-very-long-working-directory-name";
  Object.defineProperties(text(long), { scrollWidth: { value: 240, configurable: true }, clientWidth: { value: 96, configurable: true } });
  await act(async () => hover(chipFor(long)));
  expect(tab(long).title).toBe(long);
  // Once it fits again (a wider window), the next hover drops the tooltip.
  Object.defineProperty(text(long), "clientWidth", { value: 240, configurable: true });
  await act(async () => hover(chipFor(long)));
  expect(tab(long).hasAttribute("title")).toBe(false);

  await act(async () => hover(chipFor("index.ts")));
  expect(tab("index.ts").title).toBe("/workspace/src/index.ts");
});

it("holds tab widths while closing tabs with the pointer, until the pointer leaves the bar or a tab opens", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const width = this.classList.contains("husk-tab-chip") ? 141.5 : 0;
    return { x: 0, y: 0, left: 0, right: width, top: 0, bottom: 37, width, height: 37, toJSON: () => ({}) };
  });
  const props = crowdedTabBarProps();
  await act(async () => root.render(createElement(TabBar, props)));
  const list = container.querySelector<HTMLElement>('[role="tablist"]')!;
  const close = (name: string) => chipFor(name).querySelector<HTMLButtonElement>(".husk-tab-close")!;

  // A key press on the close button (detail 0) closes without holding widths.
  await act(async () => close("Long-running terminal 3").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })));
  expect(props.onCloseTerm).toHaveBeenLastCalledWith(3);
  expect(list.style.getPropertyValue("--husk-tab-width")).toBe("");

  await act(async () => close("Long-running terminal 4").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
  expect(props.onCloseTerm).toHaveBeenLastCalledWith(4);
  expect(list.style.getPropertyValue("--husk-tab-width")).toBe("141.5px");
  expect(list.style.getPropertyValue("--husk-tab-min-width")).toBe("141.5px");

  const bar = container.querySelector<HTMLElement>(".husk-tab-bar")!;
  await act(async () => bar.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: document.body })));
  expect(list.style.getPropertyValue("--husk-tab-width")).toBe("");

  await act(async () => close("Long-running terminal 5").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
  expect(list.style.getPropertyValue("--husk-tab-width")).toBe("141.5px");
  const more = [...props.termTabs, { id: 21, title: "New", root: { kind: "leaf" as const, id: 21 }, focused: 21 }];
  await act(async () => root.render(createElement(TabBar, { ...props, termTabs: more })));
  expect(list.style.getPropertyValue("--husk-tab-width")).toBe("");
});

it("keeps room for the widest layout actions whenever a terminal is open, so tab widths never follow the active tab", async () => {
  await act(async () => root.render(createElement(TabBar, tabBarProps({
    openFiles: [{ path: "/workspace/src/index.ts", name: "index.ts" }],
    active: { kind: "file", path: "/workspace/src/index.ts" },
  }))));
  const reserve = container.querySelector<HTMLElement>(".husk-tab-trailing .husk-tab-actions-reserve")!;
  expect(reserve.getAttribute("aria-hidden")).toBe("true");
  expect(reserve.querySelector("button")).toBeNull();
  // Each slot holds both of its labels, so it is as wide as the wider one.
  expect([...reserve.querySelectorAll(".husk-tab-action-pair")].map((slot) => [...slot.children].map((label) => label.textContent)))
    .toEqual([["Split", "Switch pane"]]);
  expect([...reserve.children].map((slot) => slot.textContent)).toEqual(["SplitSwitch pane", "Focus", ""]);
  expect(container.querySelector(".husk-tab-actions")).toBeNull();

  await act(async () => root.render(createElement(TabBar, tabBarProps({
    termTabs: [],
    openFiles: [{ path: "/workspace/src/index.ts", name: "index.ts" }],
    active: { kind: "file", path: "/workspace/src/index.ts" },
  }))));
  expect(container.querySelector(".husk-tab-trailing")).toBeNull();
});

it("sizes tabs to one shared width that compresses to a readable minimum, with compact pinned tabs", () => {
  const css = readFileSync(resolve("src/shell/TabBar.css"), "utf8").replace(/\r\n/g, "\n");
  const rule = (selector: string) => css.slice(css.indexOf(`${selector} {`)).split("}")[0];
  expect(css).toMatch(/--husk-tab-width: 1[6-9]\dpx;/);
  expect(css).toMatch(/--husk-tab-min-width: 1[0-4]\dpx;/);
  const shared = rule(".husk-tab-chip,\n.husk-tab-rename");
  for (const declaration of ["flex: 0 1 var(--husk-tab-width)", "width: var(--husk-tab-width)", "min-width: var(--husk-tab-min-width)"]) {
    expect(shared).toContain(declaration);
  }
  const pinned = rule('.husk-tab-chip[data-pinned="true"],\n.husk-tab-rename[data-pinned="true"]');
  for (const declaration of ["flex: 0 0 auto", "width: auto", "max-width: 152px"]) expect(pinned).toContain(declaration);
  // The title's hidden copy reserves its active weight; the shell sets that weight.
  const copy = css.slice(css.lastIndexOf('.husk-tab-chip[data-pinned="true"] .husk-tab-label::after {')).split("}")[0];
  for (const declaration of ["content: attr(data-label)", "height: 0", "visibility: hidden"]) expect(copy).toContain(declaration);
  expect(css).not.toMatch(/(^|\n)\.husk-tab-label::after/);
  expect(css).toContain(":root[data-glyph] .husk-tab-label::after { font-weight: var(--glyph-weight-medium); }");
  expect(css).toMatch(/:root\[data-glyph\] \.husk-tab-chip\[data-active-tab="true"\] \{[^}]*font-weight: var\(--glyph-weight-medium\);/);
  // Both the rename field and the chip fit inside the border and padding in both densities.
  expect(rule(":root[data-glyph] :is(.husk-tab-chip, .husk-tab-rename)")).toContain("height: calc(var(--tab-strip-height) - 6px)");
});

it("insets the strip inside the well and fades the selected surface without moving labels or terminal geometry", () => {
  const css = readFileSync(resolve("src/shell/TabBar.css"), "utf8").replace(/\r\n/g, "\n");
  const rule = (selector: string) => css.slice(css.indexOf(`${selector} {`)).split("}")[0];
  const bar = rule(":root[data-glyph] .husk-tab-bar:not([data-focus-mode])");
  for (const declaration of [
    "margin: var(--glyph-space-2) var(--glyph-space-2) 2px", "width: auto", "height: var(--tab-strip-height)",
    "padding: 2px", "border-radius: var(--glyph-radius-lg)", "background: var(--glyph-island-nav",
  ]) expect(bar).toContain(declaration);
  expect(rule(':root[data-glyph][data-density="compact"] .husk-tab-bar:not([data-focus-mode])')).toContain("margin-top: 6px");
  const materials = readFileSync(resolve("src/styles/appearanceThemes.css"), "utf8");
  expect(materials).toContain('[data-glyph="light"] { --tab-selected-surface: var(--glyph-raised); }');
  expect(materials).toContain("--tab-selected-surface: color-mix(in srgb, var(--chrome-accent) 11%, var(--glyph-raised))");
  expect(bar).not.toContain("var(--tab-color)");
  const material = rule(":root[data-glyph] .husk-tab-chip::before");
  for (const declaration of [
    "inset: 0", "border-radius: inherit", "background: var(--tab-selected-surface)", "opacity: 0",
    "opacity var(--glyph-change) var(--glyph-ease)", "transform var(--glyph-change) var(--glyph-ease)", "pointer-events: none",
  ]) expect(material).toContain(declaration);
  const selected = rule(':root[data-glyph] .husk-tab-chip[data-active-tab="true"]::before');
  expect(selected).toContain("opacity: 1");
  expect(selected).toContain("transform: none");
  expect(css).toMatch(/@media \(forced-colors: active\) \{\s*:root\[data-glyph\] \.husk-tab-chip\[data-active-tab="true"\]::before \{\s*border: 1px solid Highlight;/);
});

it("marks the saved Ask colour independently of selection in either pinned position", async () => {
  for (const aiPinned of [true, false]) {
    for (const active of [{ kind: "term" as const, id: 1 }, { kind: "ai" as const }]) {
      const props = tabBarProps({ aiOpen: true, aiColor: "border-l-red-500", aiPinned, active });
      await act(async () => root.render(createElement(TabBar, props)));
      const tab = container.querySelector<HTMLElement>('[role="tab"][aria-label="Ask Glyph"]')!;
      const chip = tab.closest<HTMLElement>(".husk-tab-chip")!;
      expect(chip.style.getPropertyValue("--tab-color")).toBe("#ef4444");
      expect(chip.querySelector(".husk-tab-color-mark")).not.toBeNull();
      expect(tab.getAttribute("aria-selected")).toBe(String(active.kind === "ai"));
      expect(chip.querySelector(".husk-tab-state[data-state]")).toBeNull();
      expect(container.querySelectorAll(".husk-tab-color-mark")).toHaveLength(1);
    }
  }
});

it("shows tabs in the shared visual order that ⌘1–9, Ctrl+Tab and the navigator use", async () => {
  const leaf = (id: number) => ({ kind: "leaf" as const, id });
  const state = {
    termTabs: [{ id: 3, title: "Production", pinned: true, root: leaf(3), focused: 3 }, { id: 1, title: "relay", root: leaf(1), focused: 1 }],
    openFiles: [{ path: "/w/a.ts", name: "a.ts" }, { path: "/w/pinned.ts", name: "pinned.ts", pinned: true }, { path: "/w/b.ts", name: "b.ts" }],
    settingsOpen: true,
    aiOpen: true,
  };
  for (const aiPinned of [false, true]) {
    await act(async () => root.render(createElement(TabBar, tabBarProps({ ...state, aiPinned }))));
    const shown = [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.getAttribute("aria-label"));
    const expected = visualTabOrder({ ...state, aiPinned }).map((ref) => ref.kind === "term" ? state.termTabs.find((tab) => tab.id === ref.id)!.title
      : ref.kind === "file" ? state.openFiles.find((file) => file.path === ref.path)!.name
        : ref.kind === "settings" ? "Settings" : "Ask Glyph");
    expect(shown).toEqual(expected);
  }
});

it("leaves a scrolled strip where it is when background tabs change, and reveals the active tab when it changes or moves", async () => {
  const bounds = { stripLeft: 100, stripRight: 400, tabLeft: 200, tabRight: 312 };
  mockTabGeometry(bounds);
  const props = crowdedTabBarProps({ active: { kind: "term", id: 1 } });
  await act(async () => root.render(createElement(TabBar, props)));
  const strip = container.querySelector<HTMLElement>(".husk-tab-strip")!;
  expect(strip.scrollLeft).toBe(0);
  // Someone scrolls the strip to look at other tabs; the active tab is now out of view.
  strip.scrollLeft = 500;
  bounds.tabLeft = -300; bounds.tabRight = -188;
  // A background terminal retitles itself, and another finishes a command.
  const retitled = props.termTabs.map((tab) => tab.id === 7 ? { ...tab, title: "api" } : tab.id === 9 ? { ...tab, root: { ...tab.root } } : tab);
  await act(async () => root.render(createElement(TabBar, { ...props, termTabs: retitled })));
  expect(strip.scrollLeft).toBe(500);
  // Pinning another terminal moves the active tab: it is revealed.
  const pinned = [{ ...retitled[6], pinned: true }, ...retitled.filter((tab) => tab.id !== 7)];
  await act(async () => root.render(createElement(TabBar, { ...props, termTabs: pinned })));
  expect(strip.scrollLeft).toBe(80);
  // So is a newly selected tab.
  strip.scrollLeft = 500;
  await act(async () => root.render(createElement(TabBar, { ...props, termTabs: pinned, active: { kind: "term", id: 2 } })));
  expect(strip.scrollLeft).toBe(80);
});

it("marks a terminal running while a pane runs a command it saw start, and a file whose text closing would lose", async () => {
  const split = { kind: "split" as const, id: 9, dir: "row" as const, ratio: 0.5, a: { kind: "leaf" as const, id: 21 }, b: { kind: "leaf" as const, id: 22 } };
  const props = tabBarProps({
    termTabs: [
      { id: 1, title: "relay", root: split, focused: 21 },
      { id: 2, title: "Production", pinned: true, root: { kind: "leaf", id: 23 }, focused: 23 },
    ],
    openFiles: [{ path: "/w/index.ts", name: "index.ts" }, { path: "/w/pinned.md", name: "pinned.md", pinned: true }, { path: "/w/new.ts", name: "new.ts" }],
  });
  for (const leaf of [21, 22, 23]) initializeTerminalStatus(leaf, `tab-indicator-${leaf}`);
  try {
    await act(async () => root.render(createElement(TabBar, props)));
    const tab = (name: string) => [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((element) => element.getAttribute("aria-label")!.startsWith(name))!;
    const dot = (name: string) => tab(name).querySelector<HTMLElement>(".husk-tab-state");
    expect(dot("relay")).toBeNull();
    // A pinned tab keeps the dot's room, so it never changes width.
    expect(dot("Production")!.dataset.state).toBeUndefined();
    expect(tab("Production").closest<HTMLElement>(".husk-tab-chip")!.dataset.reserveIndicator).toBe("true");
    expect(dot("pinned.md")!.dataset.state).toBeUndefined();

    // The unfocused pane of a split tab runs a command.
    await act(async () => startTerminalStatusCommand(22, "npm test", 1));
    expect(dot("relay")!.dataset.state).toBe("running");
    expect(tab("relay").getAttribute("aria-label")).toBe("relay, 2 panes, running");
    expect(tab("relay").closest<HTMLElement>(".husk-tab-chip")!.dataset.indicator).toBe("running");
    await act(async () => startTerminalStatusCommand(23, "pnpm dev", 2));
    expect(dot("Production")!.dataset.state).toBe("running");
    await act(async () => completeTerminalStatusCommand(22, 0, 3));
    expect(dot("relay")).toBeNull();
    expect(tab("relay").getAttribute("aria-label")).toBe("relay, 2 panes");

    await act(async () => { markSaved("/w/index.ts", 1); markModified("/w/index.ts", 2); });
    expect(dot("index.ts")!.dataset.state).toBe("modified");
    expect(tab("index.ts").getAttribute("aria-label")).toBe("index.ts, unsaved changes");
    // The close button keeps the plain name.
    expect(container.querySelector('[aria-label="Close index.ts"]')).not.toBeNull();
    await act(async () => markDeleted("/w/index.ts"));
    expect(tab("index.ts").getAttribute("aria-label")).toBe("index.ts, deleted on disk");
    await act(async () => { markSaved("/w/pinned.md", 1); markModified("/w/pinned.md", 4); });
    expect(dot("pinned.md")!.dataset.state).toBe("modified");
    // A new file's placeholder loses nothing until typed into.
    await act(async () => markNew("/w/new.ts"));
    expect(dot("new.ts")).toBeNull();
    await act(async () => markModified("/w/new.ts", 2));
    expect(tab("new.ts").getAttribute("aria-label")).toBe("new.ts, unsaved new file");
    await act(async () => markSaved("/w/new.ts", 2));
    expect(dot("new.ts")).toBeNull();
  } finally {
    for (const leaf of [21, 22, 23]) disposeTerminalStatus(leaf);
    for (const path of ["/w/index.ts", "/w/pinned.md", "/w/new.ts"]) clearState(path);
  }
});

function mockStripLayout(layout: { clientWidth: number; scrollWidth: number }) {
  const left = 100;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const box = (x: number, width: number) => ({ x, y: 0, left: x, right: x + width, top: 0, bottom: 29, width, height: 29, toJSON: () => ({}) });
    const strip = this.closest(".husk-tab-bar")?.querySelector<HTMLElement>(".husk-tab-strip");
    if (this.classList.contains("husk-tab-strip")) return box(left, layout.clientWidth);
    if (this.classList.contains("husk-tab-overflow")) return box(left + layout.clientWidth, 46);
    if (this.classList.contains("husk-tab-chip")) {
      // Tabs share the strip's content width, with a 2px gap between them.
      const chips = [...this.parentElement!.children];
      const pitch = layout.scrollWidth / chips.length;
      return box(left + chips.indexOf(this) * pitch - (strip?.scrollLeft ?? 0), pitch - 2);
    }
    return box(0, 0);
  });
  return (strip: HTMLElement) => Object.defineProperties(strip, {
    // The navigator consumes a fixed slot in the flex row only while mounted.
    clientWidth: { get: () => layout.clientWidth + (strip.parentElement?.querySelector(".husk-tab-overflow") ? 0 : 46), configurable: true },
    scrollWidth: { get: () => layout.scrollWidth, configurable: true },
  });
}

it("signposts tabs out of view: fades on the hidden sides, and a count that opens the Tab Navigator", async () => {
  const layout = { clientWidth: 300, scrollWidth: 22 * 130 };
  const define = mockStripLayout(layout);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  const onShowAllTabs = vi.fn();
  const props = crowdedTabBarProps({ onShowAllTabs, termTabs: crowdedTabBarProps().termTabs.map((tab) => ({ ...tab, root: { kind: "leaf" as const, id: 300 + tab.id }, focused: 300 + tab.id })) });
  initializeTerminalStatus(320, "overflow-indicator");
  try {
    await act(async () => root.render(createElement(TabBar, props)));
    const strip = container.querySelector<HTMLElement>(".husk-tab-strip")!;
    define(strip);
    await act(async () => root.render(createElement(TabBar, { ...props })));
    const control = () => container.querySelector<HTMLButtonElement>(".husk-tab-overflow");
    // Two tabs fit, a third is mostly cut off: 20 of 22 are out of view, all to the right.
    expect(control()!.textContent).toBe("20");
    expect(control()!.getAttribute("aria-label")).toBe("Show all 22 tabs. 20 are out of view.");
    expect(strip.dataset.overflowRight).toBe("true");
    expect(strip.dataset.overflowLeft).toBeUndefined();
    expect(control()!.dataset.indicator).toBeUndefined();

    // Scrolled to the middle: both sides fade.
    strip.scrollLeft = 650;
    await act(async () => strip.dispatchEvent(new Event("scroll")));
    expect(strip.dataset.overflowLeft).toBe("true");
    expect(strip.dataset.overflowRight).toBe("true");
    expect(control()!.textContent).toBe("20");

    // A tab out of view starts running: the count says so.
    await act(async () => startTerminalStatusCommand(320, "pnpm dev", 1));
    expect(control()!.dataset.indicator).toBe("running");
    expect(control()!.getAttribute("aria-label")).toBe("Show all 22 tabs. 20 are out of view, 1 running.");
    await act(async () => control()!.click());
    expect(onShowAllTabs).toHaveBeenCalledOnce();

    // Removing the control gives the last tab enough room; the navigator
    // releases its slot even if the tabs cannot fit beside it.
    layout.scrollWidth = layout.clientWidth + 30;
    strip.scrollLeft = 0;
    await act(async () => root.render(createElement(TabBar, { ...props })));
    expect(control()).toBeNull();
    expect(strip.dataset.overflowRight).toBeUndefined();
    // Further growth leaves both the control and the fades off.
    layout.scrollWidth = layout.clientWidth;
    await act(async () => root.render(createElement(TabBar, { ...props })));
    expect(control()).toBeNull();
    expect(strip.dataset.overflowRight).toBeUndefined();
    // Overflow by less than half a tab: the control returns without a count.
    layout.clientWidth = 2800;
    layout.scrollWidth = layout.clientWidth + 48;
    await act(async () => root.render(createElement(TabBar, { ...props })));
    expect(control()!.textContent).toBe("");
    // The running tab is in view now, so the control no longer flags it.
    expect(control()!.getAttribute("aria-label")).toBe("Show all 22 tabs.");
    expect(control()!.dataset.indicator).toBeUndefined();
  } finally {
    disposeTerminalStatus(320);
  }
});

it("closes other tabs, or those to the right, of the clicked tab's own kind in strip order, never pinned ones", async () => {
  const term = (id: number, title: string, pinned?: boolean) => ({ id, title, root: { kind: "leaf" as const, id }, focused: id, ...(pinned ? { pinned } : {}) });
  const onCloseTerms = vi.fn();
  const onCloseFiles = vi.fn();
  const props = tabBarProps({
    termTabs: [term(1, "pinned shell", true), term(2, "relay"), term(3, "api")],
    // b.ts is pinned, so the strip shows it first, before the terminals, and both other files sit to its right.
    openFiles: [{ path: "/w/a.ts", name: "a.ts" }, { path: "/w/c.ts", name: "c.ts" }, { path: "/w/b.ts", name: "b.ts", pinned: true }],
    active: { kind: "term", id: 2 },
    onCloseTerms, onCloseFiles,
  });
  await act(async () => root.render(createElement(TabBar, props)));
  const item = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')].find((button) => button.textContent?.trim() === label);
  const menuFor = (name: string) => act(async () => { chipFor(name).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); });
  const dismiss = () => act(async () => { document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });

  await menuFor("relay");
  expect(item("Close other terminals")!.disabled).toBe(false);
  expect(item("Close other files")).toBeUndefined();
  await act(async () => item("Close terminals to the right")!.click());
  expect(onCloseTerms).toHaveBeenCalledExactlyOnceWith(2, "right");
  expect(document.querySelector('[role="menu"]')).toBeNull();

  await menuFor("api");
  expect(item("Close terminals to the right")!.disabled).toBe(true);
  await act(async () => item("Close other terminals")!.click());
  expect(onCloseTerms).toHaveBeenLastCalledWith(3, "others");

  // Only a pinned tab beside it: nothing to close either way.
  await act(async () => root.render(createElement(TabBar, { ...props, termTabs: [term(1, "pinned shell", true), term(2, "relay")] })));
  await menuFor("relay");
  expect(item("Close other terminals")!.disabled).toBe(true);
  expect(item("Close terminals to the right")!.disabled).toBe(true);
  await dismiss();

  await act(async () => root.render(createElement(TabBar, props)));
  await menuFor("b.ts");
  expect(item("Close other terminals")).toBeUndefined();
  await act(async () => item("Close files to the right")!.click());
  expect(onCloseFiles).toHaveBeenCalledExactlyOnceWith("/w/b.ts", "right");
  await menuFor("c.ts");
  expect(item("Close files to the right")!.disabled).toBe(true);
  await act(async () => item("Close other files")!.click());
  expect(onCloseFiles).toHaveBeenLastCalledWith("/w/c.ts", "others");

  // Without the handlers (no bulk close wired) the menu offers neither.
  await act(async () => root.render(createElement(TabBar, { ...props, onCloseTerms: undefined, onCloseFiles: undefined })));
  await menuFor("relay");
  expect(item("Close other terminals")).toBeUndefined();
  expect(item("Close terminals to the right")).toBeUndefined();
  await dismiss();
});

it("opens a tab's menu from the keyboard with its first item focused, moves by arrow, Home, End and letter past disabled items, and gives focus back on Escape", async () => {
  const term = (id: number, title: string) => ({ id, title, root: { kind: "leaf" as const, id }, focused: id });
  await act(async () => root.render(createElement(TabBar, tabBarProps({ termTabs: [term(1, "relay"), term(2, "api")], onCloseTerms: vi.fn() }))));
  // The last tab: nothing to its right, so that item is disabled and skipped.
  const tab = container.querySelector<HTMLElement>('[role="tab"][aria-label="api"]')!;
  tab.focus();
  const press = (target: Element, key: string, init: KeyboardEventInit = {}) =>
    act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })); });
  await press(tab, "F10", { shiftKey: true });
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  expect(menu.getAttribute("aria-label")).toBe("api");
  const right = [...menu.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Close terminals to the right")!;
  expect(right.disabled).toBe(true);
  const enabled = [...menu.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
  expect(enabled.length).toBeGreaterThan(3);
  expect(document.activeElement).toBe(enabled[0]);
  const visited = new Set<Element | null>();
  for (let step = 0; step < enabled.length; step += 1) {
    await press(document.activeElement!, "ArrowDown");
    visited.add(document.activeElement);
  }
  expect(visited.has(right)).toBe(false);
  expect(visited.size).toBe(enabled.length);
  // A full lap ends where it began; Up wraps to the last item.
  expect(document.activeElement).toBe(enabled[0]);
  await press(document.activeElement!, "ArrowUp");
  expect(document.activeElement).toBe(enabled[enabled.length - 1]);
  await press(document.activeElement!, "Home");
  expect(document.activeElement).toBe(enabled[0]);
  await press(document.activeElement!, "End");
  expect(document.activeElement).toBe(enabled[enabled.length - 1]);
  await press(document.activeElement!, "c");
  expect(document.activeElement!.textContent?.trim().toLowerCase().startsWith("c")).toBe(true);
  await press(document.activeElement!, "Escape");
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(tab);
  // The ContextMenu key opens it too, and Tab leaves it.
  await press(tab, "ContextMenu");
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  await press(document.activeElement!, "Tab");
  expect(document.querySelector('[role="menu"]')).toBeNull();
});

it("gives focus back to the tab once a menu action's question is answered, unless focus moved on", async () => {
  const term = (id: number, title: string) => ({ id, title, root: { kind: "leaf" as const, id }, focused: id });
  let answer: () => void = () => {};
  // Like a confirmation dialog: takes focus, then goes away when answered.
  const ask = () => new Promise<void>((resolve) => {
    const dialog = document.createElement("button");
    document.body.append(dialog);
    dialog.focus();
    answer = () => { dialog.remove(); resolve(); };
  });
  const onCloseTerms = vi.fn(ask);
  const onCloseFile = vi.fn(ask);
  await act(async () => root.render(createElement(TabBar, tabBarProps({
    termTabs: [term(1, "relay"), term(2, "api")], openFiles: [{ path: "/w/a.ts", name: "a.ts" }], onCloseTerms, onCloseFile,
  }))));
  const tab = container.querySelector<HTMLElement>('[role="tab"][aria-label="relay"]')!;
  const frame = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
  const choose = async (from: HTMLElement, label: string) => {
    from.focus();
    await act(async () => { from.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })); });
    const item = [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')].find((button) => button.textContent?.trim() === label)!;
    await act(async () => item.click());
  };
  await choose(tab, "Close terminals to the right");
  expect(onCloseTerms).toHaveBeenCalledExactlyOnceWith(1, "right");
  await act(async () => answer());
  await frame();
  expect(document.activeElement).toBe(tab);
  // The single Close of a file asks about unsaved text the same way.
  const file = container.querySelector<HTMLElement>('[role="tab"][aria-label="a.ts"]')!;
  await choose(file, "Close");
  expect(onCloseFile).toHaveBeenCalledExactlyOnceWith("/w/a.ts");
  await act(async () => answer());
  await frame();
  expect(document.activeElement).toBe(file);
  // Focus that moved on, for example into a terminal, stays where it went.
  await choose(tab, "Close terminals to the right");
  const elsewhere = document.createElement("textarea");
  document.body.append(elsewhere);
  await act(async () => { answer(); elsewhere.focus(); });
  await frame();
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
});

it("shows each preview as a tab after the files, never with its credentials, with a menu that keeps, moves, copies or closes it", async () => {
  const web: Preview = {
    id: "p1", source: { kind: "web", url: "http://fixture-octocat:fixture-not-a-real-token@127.0.0.1:5173/app" }, sourceVersion: 0,
    title: "127.0.0.1:5173", quick: true, presentation: "tab", viewport: FILL,
  };
  const local: Preview = {
    id: "p2", source: { kind: "local", path: "/w/site/index.html" }, sourceVersion: 0,
    title: "index.html", quick: false, presentation: "side", viewport: FILL,
  };
  const onSelectPreview = vi.fn();
  const onClosePreview = vi.fn();
  await act(async () => root.render(createElement(TabBar, tabBarProps({
    openFiles: [{ path: "/w/a.ts", name: "a.ts" }],
    settingsOpen: true,
    previews: [web, local],
    active: { kind: "preview", id: "p1" },
    onSelectPreview,
    onClosePreview,
  }))));
  const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')];
  expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual([
    "Terminal 1", "a.ts", "127.0.0.1:5173, quick preview", "index.html, beside the workspace", "Settings",
  ]);
  const [webTab, localTab] = [tabs[2], tabs[3]];
  expect(webTab.getAttribute("aria-selected")).toBe("true");
  expect(webTab.title).toBe("http://127.0.0.1:5173/app");
  expect(webTab.closest('[data-quick="true"]')).not.toBeNull();
  expect(localTab.closest("[data-quick]")).toBeNull();
  expect(container.innerHTML).not.toContain("fixture-not-a-real-token");
  await act(async () => localTab.click());
  expect(onSelectPreview).toHaveBeenCalledExactlyOnceWith("p2");
  await act(async () => webTab.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
  expect(keepPreview).toHaveBeenCalledExactlyOnceWith("p1");

  const menuItems = async (tab: HTMLElement) => {
    await act(async () => tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
    return [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')];
  };
  const named = (items: HTMLButtonElement[], label: string) => items.find((item) => item.textContent?.trim() === label);
  let items = await menuItems(webTab);
  expect(items.map((item) => item.textContent?.trim())).toEqual([
    "New terminal", "Keep open", "Show beside the workspace", "Open in its own window", "Copy address", "Open in system browser", "Close preview",
  ]);
  await act(async () => named(items, "Open in system browser")!.click());
  expect(openUrl).toHaveBeenCalledExactlyOnceWith("http://127.0.0.1:5173/app");
  items = await menuItems(webTab);
  await act(async () => named(items, "Open in its own window")!.click());
  expect(setPresentation).toHaveBeenLastCalledWith("p1", "window");

  // A local file is never handed to the system browser, and a preview beside
  // the workspace offers to go back to its tab.
  items = await menuItems(localTab);
  expect(named(items, "Open in system browser")).toBeUndefined();
  expect(named(items, "Keep open")).toBeUndefined();
  await act(async () => named(items, "Back to its tab")!.click());
  expect(setPresentation).toHaveBeenLastCalledWith("p2", "tab");
  items = await menuItems(localTab);
  await act(async () => named(items, "Close preview")!.click());
  expect(onClosePreview).toHaveBeenCalledExactlyOnceWith("p2");
  expect(document.querySelector('[role="menu"]')).toBeNull();
});

it("leads each tab with its kind's icon in its feature's hue, and names a remote shell in words", async () => {
  const props = tabBarProps({
    termTabs: [
      { id: 1, title: "Terminal 1", root: { kind: "leaf", id: 41 }, focused: 41 },
      { id: 2, title: "deploy", root: { kind: "leaf", id: 42 }, focused: 42 },
      { id: 3, title: "Production", color: "border-l-amber-500", root: { kind: "leaf", id: 43 }, focused: 43 },
    ],
    openFiles: [{ path: "/workspace/src/index.ts", name: "index.ts" }],
    settingsOpen: true,
    aiOpen: true,
  });
  for (const leaf of [41, 42, 43]) initializeTerminalStatus(leaf, `tab-identity-${leaf}`);
  try {
    await act(async () => root.render(createElement(TabBar, props)));
    const chip = (name: string) => [...container.querySelectorAll<HTMLElement>('[role="tab"]')]
      .find((tab) => tab.getAttribute("aria-label")!.startsWith(name))!.closest<HTMLElement>(".husk-tab-chip")!;
    expect(chip("Ask Glyph").dataset.tabHue).toBe("glyph");
    // A file tab shows the Explorer's icon for its type, not the artwork image.
    expect(chip("index.ts").dataset.tabHue).toBe("files");
    expect(chip("index.ts").querySelector(".tab-identity-icon.explorer-entry-icon")?.getAttribute("data-entry-icon")).toBe("code");
    expect(container.querySelector(".husk-tab-chip img")).toBeNull();
    for (const name of ["Terminal 1", "deploy", "Settings"]) {
      expect(chip(name).dataset.tabHue, name).toBeUndefined();
      expect(chip(name).querySelector(".tab-identity-icon"), name).not.toBeNull();
    }

    // An observed remote shell turns the icon cyan and says where it runs.
    await act(async () => observeTerminalStatusScope(42, { observedHost: "prod-1", isRemote: true, remoteTarget: null }));
    expect(chip("deploy").dataset.tabHue).toBe("connect");
    expect(chip("deploy").querySelector('[role="tab"]')!.getAttribute("aria-label")).toBe("deploy, remote: prod-1");
    // A user's tab colour stays the tab's identity; the words still say remote.
    await act(async () => observeTerminalStatusScope(43, { observedHost: undefined, isRemote: true, remoteTarget: null }));
    expect(chip("Production").dataset.tabColor).toBe("true");
    expect(chip("Production").querySelector('[role="tab"]')!.getAttribute("aria-label")).toBe("Production, remote");
    await act(async () => observeTerminalStatusScope(42, { observedHost: null, isRemote: false, remoteTarget: null, boundary: true }));
    expect(chip("deploy").dataset.tabHue).toBeUndefined();
    expect(chip("deploy").querySelector('[role="tab"]')!.getAttribute("aria-label")).toBe("deploy");

    // The strip's menu lists every tab behind the same icon and hue.
    await act(async () => container.querySelector(".husk-tab-new")!.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: 20, clientY: 20,
    })));
    const entries = [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')].slice(1);
    expect(entries.map((entry) => entry.textContent)).toEqual(["Terminal 1", "deploy", "Production", "index.ts", "Settings", "Ask Glyph"]);
    for (const entry of entries) expect(entry.querySelector("svg"), entry.textContent!).not.toBeNull();
    expect(entries.map((entry) => entry.dataset.tabHue ?? null)).toEqual([null, null, "connect", "files", null, "glyph"]);
    expect(entries[2].getAttribute("aria-label")).toBe("Production, remote");
  } finally {
    for (const leaf of [41, 42, 43]) disposeTerminalStatus(leaf);
  }
});

it("draws identity hues on icon colour only, keeps generic controls slate and centres the row's controls", () => {
  const css = readFileSync(resolve("src/shell/TabBar.css"), "utf8").replace(/\r\n/g, "\n");
  // Hues reach the icons only through custom properties and `color`.
  for (const match of css.matchAll(/([a-z-]+)\s*:[^;{}]*var\(--(?:glyph-hue-(?:glyph|files|connect)|tab-hue|tab-rest)\b/g)) {
    expect(["color"].includes(match[1]) || match[1].startsWith("--"), match[0]).toBe(true);
  }
  expect(css).toContain(".husk-tab-chip:is(:hover, [data-active-tab=\"true\"]) .tab-identity-icon { color: var(--tab-hue); }");
  // A colour the user gave a tab is declared after the hues, so it wins.
  expect(css.indexOf('.husk-tab-chip[data-tab-color="true"] {')).toBeGreaterThan(css.indexOf('[data-tab-hue="connect"]'));
  expect(css).not.toMatch(/tab-identity-icon[^{]*\{[^}]*--chrome-accent/);
  for (const control of [".husk-tab-chip .husk-tab-close {", ".husk-tab-bar .husk-tab-new {"]) {
    expect(css.slice(css.indexOf(control)).split("}")[0]).toContain("color: var(--glyph-icon-neutral, var(--text-muted));");
  }
  const controls = css.slice(css.indexOf(":root[data-glyph] .husk-tab-bar .husk-tab-new,")).split("}")[0];
  expect(controls).toContain(".husk-tab-bar .husk-tab-overflow,");
  expect(controls).toContain(".husk-tab-action {");
  expect(controls).toContain("height: var(--glyph-control-md);");
  expect(controls).not.toMatch(/margin-bottom|29px/);
});

it("ends every tab menu with the Command Center when the workspace offers it, and Recall only on the active terminal tab", async () => {
  const open = vi.fn();
  const onOpenTermHistory = vi.fn();
  const props = tabBarProps({
    termTabs: [
      { id: 1, title: "api", root: { kind: "leaf", id: 1 }, focused: 1 },
      { id: 2, title: "relay", root: { kind: "split", id: 9, dir: "row", ratio: 0.5, a: { kind: "leaf", id: 2 }, b: { kind: "leaf", id: 3 } }, focused: 3 },
    ],
    openFiles: [{ path: "/w/a.ts", name: "a.ts" }],
    settingsOpen: true, aiOpen: true,
    active: { kind: "term", id: 2 },
    onOpenTermHistory,
  });
  // The label without the shortcut hint, which is aria-hidden.
  const label = (item: Element) => [...item.childNodes]
    .filter((node) => !(node instanceof Element && node.getAttribute("aria-hidden") === "true")).map((node) => node.textContent).join("").trim();
  const items = () => [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')];
  const labels = () => items().map(label);
  const menuOn = (target: Element) => act(async () => target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
  const dismiss = () => act(async () => { document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  const tab = (name: string) => [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((node) => node.getAttribute("aria-label")?.startsWith(name))!;

  // Without a provider, neither entry: the existing menus are unchanged.
  await act(async () => root.render(createElement(TabBar, tabBarProps({ ...props, onOpenTermHistory: undefined }))));
  await menuOn(tab("relay"));
  expect(labels()).not.toContain("Command Center…");
  expect(labels()).not.toContain("Search command history…");
  await dismiss();

  await act(async () => root.render(createElement(CommandCenterContext.Provider, { value: open }, createElement(TabBar, props))));
  // The active terminal tab: both, after the tab's own actions, Recall aimed at its focused pane.
  await menuOn(tab("relay"));
  expect(labels().slice(-2)).toEqual(["Command Center…", "Search command history…"]);
  expect(labels().filter((entry) => entry === "Command Center…")).toHaveLength(1);
  expect(items().slice(-2)[0]!.previousElementSibling?.className).toBe("husk-context-menu-separator");
  const recall = items().slice(-1)[0]!;
  expect(recall.getAttribute("aria-keyshortcuts")).toBe("Control+R");
  expect(recall.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe("Ctrl+R");
  await act(async () => recall.click());
  expect(onOpenTermHistory).toHaveBeenCalledExactlyOnceWith(3);
  expect(document.querySelector('[role="menu"]')).toBeNull();

  // Another terminal, a file, Settings, Ask Glyph and the strip: the Command Center alone.
  for (const target of [tab("api"), tab("a.ts"), tab("Settings"), tab(BRAND.ask), container.querySelector(".husk-tab-new")!]) {
    await menuOn(target);
    expect(labels().slice(-1)[0], target.getAttribute("aria-label") ?? "strip").toBe("Command Center…");
    expect(labels()).not.toContain("Search command history…");
    await dismiss();
  }
  await menuOn(tab("api"));
  const center = items().slice(-1)[0]!;
  expect(center.getAttribute("aria-keyshortcuts")).toBe(commandCenterShortcut().aria);
  expect(center.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe(commandCenterShortcut().label);
  await act(async () => center.click());
  expect(open).toHaveBeenCalledExactlyOnceWith();
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(props.onSelectTerm).not.toHaveBeenCalled();
  expect(props.onNewTerm).not.toHaveBeenCalled();
});
