// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SidebarRail, sidebarRailParent, visibleRailSlots, type SidebarViewId } from "./SidebarRail";
let root: Root; let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
it.each(["tools-hub", "docker", "kubernetes", "tailscale"] as const)("keeps Tools selected inside %s", async (view) => {
  await act(async () => root.render(createElement(SidebarRail, { view, onSelectView: vi.fn() })));
  const tools = container.querySelector('[aria-label="Tools"]');
  expect(tools?.getAttribute("aria-pressed")).toBe("true");
  expect(tools?.classList.contains("sidebar-rail-button")).toBe(true);
  expect(tools?.classList.contains("is-active")).toBe(true);
  expect(container.querySelectorAll(".sidebar-rail-button.is-active")).toHaveLength(1);
  expect(container.querySelector('[aria-label="Plugins"]')).toBeNull();
});
it("moves the accent state with the selected destination", async () => {
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "tools-hub", onSelectView: select })));
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select })));
  expect(container.querySelector('[aria-label="Tools"]')?.classList.contains("is-active")).toBe(false);
  expect(container.querySelector('[aria-label="Files"]')?.classList.contains("is-active")).toBe(true);
  expect(container.querySelectorAll(".sidebar-rail-button.is-active")).toHaveLength(1);
});
it("provides keyboard navigation without changing the selected view until activated", async () => {
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select })));
  const first = container.querySelector<HTMLButtonElement>("[data-rail-button]")!; first.focus();
  await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Source control");
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })));
  expect(document.activeElement).toBe(first);
  await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Tools");
  expect(select).not.toHaveBeenCalled();
  await act(async () => (document.activeElement as HTMLButtonElement).click());
  expect(select).toHaveBeenCalledWith("tools-hub");
});
it("reserves a full-size More button instead of squeezing the rail", () => {
  expect(visibleRailSlots(292)).toBe(7);
  expect(visibleRailSlots(252)).toBe(5);
  expect(visibleRailSlots(52)).toBe(0);
  expect(sidebarRailParent("sftp")).toBe("remotes");
  expect(sidebarRailParent("workflows" as SidebarViewId)).toBe("workflows");
});
it("shows the active hidden destination in More and retains access to it", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 44, height: 252 } as DOMRect);
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "docker", onSelectView: select })));
  const more = container.querySelector<HTMLButtonElement>('[aria-label="More sections (Tools active)"]')!;
  expect(more).not.toBeNull();
  expect(more.classList.contains("is-active")).toBe(true);
  expect(container.querySelectorAll(".sidebar-rail-button.is-active")).toHaveLength(1);
  expect(container.querySelectorAll("[data-rail-button]")).toHaveLength(6);
  await act(async () => more.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((node) => node.textContent === "Tools")!;
  expect(item.getAttribute("aria-checked")).toBe("true");
  await act(async () => item.click());
  expect(select).toHaveBeenCalledWith("tools-hub");
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select })));
  expect(container.querySelector('[aria-label="More sections"]')?.classList.contains("is-active")).toBe(false);
  expect(container.querySelector('[aria-label="Files"]')?.classList.contains("is-active")).toBe(true);
});

it("keeps every destination available in a tall rail regardless of its narrow width", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 44, height: 600 } as DOMRect);
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn() })));
  expect(container.querySelectorAll("[data-rail-button]")).toHaveLength(7);
  expect(container.querySelector('[aria-label="More sections"]')).toBeNull();
});

it("does not indicate an open destination while the panel is collapsed", async () => {
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", panelOpen: false, onSelectView: select })));
  const files = container.querySelector<HTMLButtonElement>('[aria-label="Files"]')!;
  expect(files.getAttribute("aria-pressed")).toBe("false");
  expect(files.getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector(".is-active")).toBeNull();
  await act(async () => files.click());
  expect(select).toHaveBeenCalledExactlyOnceWith("explorer");
});

it("wraps vertical focus from first to last without opening the overflow menu", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 44, height: 252 } as DOMRect);
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn() })));
  const files = container.querySelector<HTMLButtonElement>('[aria-label="Files"]')!;
  files.focus();
  await act(async () => files.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })));
  expect(document.activeElement?.getAttribute("aria-label")).toBe("More sections");
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  expect(document.activeElement).toBe(files);
  expect(document.querySelector('[role="menu"]')).toBeNull();
});

it("preserves keyboard focus when a resize moves the focused destination into or out of More", async () => {
  let height = 600;
  let resize = () => {};
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ width: 44, height } as DOMRect));
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  await act(async () => root.render(createElement(SidebarRail, { view: "docker", onSelectView: vi.fn() })));
  container.querySelector<HTMLButtonElement>('[aria-label="Tools"]')!.focus();
  height = 252;
  await act(async () => resize());
  expect(document.activeElement?.getAttribute("aria-label")).toBe("More sections (Tools active)");
  height = 600;
  await act(async () => resize());
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Tools");
});

it("keeps Settings at the foot of the rail and out of More", async () => {
  expect(visibleRailSlots(292, 1)).toBe(5);
  expect(visibleRailSlots(332, 1)).toBe(7);
  const settings = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn(), onOpenSettings: settings, settingsActive: true })));
  const buttons = [...container.querySelectorAll<HTMLButtonElement>("[data-rail-button]")];
  const last = buttons[buttons.length - 1];
  expect(last.getAttribute("aria-label")).toBe("Settings");
  expect(last.getAttribute("aria-pressed")).toBe("true");
  expect(last.classList.contains("sidebar-rail-settings")).toBe(true);
  await act(async () => last.click());
  expect(settings).toHaveBeenCalledOnce();
});

it("starts the rail with Home, outside More, and opens it only when chosen", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 44, height: 292 } as DOMRect);
  const home = vi.fn();
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select, onOpenHome: home, onOpenSettings: vi.fn() })));
  const buttons = [...container.querySelectorAll<HTMLButtonElement>("[data-rail-button]")];
  expect(buttons[0].getAttribute("aria-label")).toBe("Home");
  expect(buttons[0].getAttribute("aria-pressed")).toBe("false");
  // Home and Settings are both reserved: 292px holds four destinations and More.
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Home", "Files", "Source control", "Remotes", "Workflows", "More sections", "Settings"]);
  expect(home).not.toHaveBeenCalled();
  await act(async () => buttons[0].click());
  expect(home).toHaveBeenCalledOnce();
  expect(select).not.toHaveBeenCalled();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select, onOpenHome: home, homeActive: true })));
  const active = container.querySelector('[aria-label="Home"]')!;
  expect(active.getAttribute("aria-pressed")).toBe("true");
  expect(active.classList.contains("is-active")).toBe(true);
});
