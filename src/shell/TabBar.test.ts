// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
    panes: 1, focusMode: false, outlineOpen: false,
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
  await act(async () => root.render(createElement(TabBar, tabBarProps({ paneControls: { ...controls, panes: 2, focusMode: true, outlineOpen: true } }))));
  expect(buttons().map((b) => b.textContent || b.getAttribute("aria-label"))).toEqual(["Switch pane", "Restore", "Session outline"]);
  expect(buttons()[1].getAttribute("aria-pressed")).toBe("true");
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
    .toEqual([["Split", "Switch pane"], ["Focus", "Restore"]]);
  expect(container.querySelector(".husk-tab-actions")).toBeNull();

  await act(async () => root.render(createElement(TabBar, tabBarProps({
    termTabs: [],
    openFiles: [{ path: "/workspace/src/index.ts", name: "index.ts" }],
    active: { kind: "file", path: "/workspace/src/index.ts" },
  }))));
  expect(container.querySelector(".husk-tab-trailing")).toBeNull();
});

it("sizes tabs to one shared width that compresses to a readable minimum, with compact pinned tabs", () => {
  const css = readFileSync(resolve("src/shell/TabBar.css"), "utf8");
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
  const shell = readFileSync(resolve("src/shell/GlyphCarbonShell.css"), "utf8");
  expect(shell).toContain(":root[data-glyph] .husk-tab-label::after { font-weight: 530; }");
  expect(shell).toMatch(/:root\[data-glyph\] \.husk-tab-chip\[data-active-tab="true"\] \{[^}]*font-weight: 530;/);
  // Chips fill the bar less its top padding in either density, never more.
  expect(shell.match(/height: calc\(var\(--glyph-tab\) - 5px\);/g)).toHaveLength(2);
  expect(shell).toMatch(/:root\[data-glyph\] \.husk-tab-bar \{[^}]*padding: 5px 9px 0;/);
});
