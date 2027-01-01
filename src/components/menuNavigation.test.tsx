// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createMenuTypeahead, handleMenuKey, menuItems } from "./menuNavigation";

let root: Root;
let host: HTMLDivElement;
const onClose = vi.fn();
const onBack = vi.fn();

function Menu({ holdTab = false, back = false }: { holdTab?: boolean; back?: boolean }) {
  const typeahead = createMenuTypeahead();
  return (
    <div role="menu" tabIndex={-1} data-testid="menu"
      onKeyDown={(event) => { handleMenuKey(event, typeahead, { onClose, holdTab, ...(back ? { onBack } : {}) }); }}>
      <button type="button" role="menuitem">Copy</button>
      <button type="button" role="menuitem" disabled>Clear screen</button>
      <button type="button" role="menuitem">Paste</button>
      <div role="menu" aria-label="Nested"><button type="button" role="menuitem">Nested item</button></div>
      <button type="button" role="menuitem">Select all</button>
    </div>
  );
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  onClose.mockReset();
  onBack.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const menu = () => host.querySelector<HTMLElement>("[data-testid=menu]")!;
const key = (key: string) => {
  const target = document.activeElement instanceof HTMLElement && menu().contains(document.activeElement) ? document.activeElement : menu();
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => { target.dispatchEvent(event); });
  return event;
};
const focused = () => document.activeElement?.textContent;

it("lists only this menu's enabled items", async () => {
  await act(async () => root.render(<Menu />));
  expect(menuItems(menu()).map((item) => item.textContent)).toEqual(["Copy", "Paste", "Select all"]);
});

it("moves with arrows, Home and End, skipping disabled and nested items", async () => {
  await act(async () => root.render(<Menu />));
  menu().focus();
  key("ArrowDown");
  expect(focused()).toBe("Copy");
  key("ArrowDown");
  expect(focused()).toBe("Paste");
  key("ArrowDown");
  expect(focused()).toBe("Select all");
  key("ArrowDown");
  expect(focused()).toBe("Copy");
  key("ArrowUp");
  expect(focused()).toBe("Select all");
  key("Home");
  expect(focused()).toBe("Copy");
  key("End");
  expect(focused()).toBe("Select all");
});

it("starts from the last item when ArrowUp opens the keyboard path", async () => {
  await act(async () => root.render(<Menu />));
  menu().focus();
  key("ArrowUp");
  expect(focused()).toBe("Select all");
});

it("jumps to an item by its first letters and keeps the letter from going anywhere else", async () => {
  await act(async () => root.render(<Menu />));
  menu().focus();
  const event = key("p");
  expect(focused()).toBe("Paste");
  expect(event.defaultPrevented).toBe(true);
  key("s");
  expect(focused()).toBe("Paste");
});

it("closes on Escape and Tab; a held Tab stays where the menu was opened", async () => {
  await act(async () => root.render(<Menu />));
  expect(key("Escape").defaultPrevented).toBe(true);
  expect(onClose).toHaveBeenLastCalledWith("escape");
  expect(key("Tab").defaultPrevented).toBe(false);
  expect(onClose).toHaveBeenLastCalledWith("tab");

  await act(async () => root.render(<Menu holdTab />));
  expect(key("Tab").defaultPrevented).toBe(true);
});

it("returns from a submenu with ArrowLeft only when the menu has a parent", async () => {
  await act(async () => root.render(<Menu />));
  expect(key("ArrowLeft").defaultPrevented).toBe(false);
  await act(async () => root.render(<Menu back />));
  expect(key("ArrowLeft").defaultPrevented).toBe(true);
  expect(onBack).toHaveBeenCalledTimes(1);
});
