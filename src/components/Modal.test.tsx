// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));
import { Modal } from "./Modal";
import { SHEET_HOST_ID, SidebarSheetContext } from "./sheetHost";

let host: HTMLDivElement;
let root: Root;
let sheet: HTMLDivElement | undefined;
const close = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); sheet?.remove(); sheet = undefined; });

it("forwards scoped class names to the inline surface without creating a dialog", async () => {
  await act(async () => root.render(createElement(Modal, {
    title: "Infrastructure", inline: true, className: "fixture-precision-surface",
    children: createElement("button", {}, "Inspect resource"),
  })));
  const panel = host.querySelector(".husk-inline-panel")!;
  expect(panel.classList.contains("fixture-precision-surface")).toBe(true);
  expect(panel.classList.contains("min-w-0")).toBe(true);
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  const body = panel.querySelector(".husk-modal-body")!;
  expect(body.classList.contains("overflow-y-auto")).toBe(true);
  expect(body.className).not.toMatch(/no-scrollbar|scrollbar-width:none|webkit-scrollbar.*hidden/);
  expect(body.querySelector("button")?.textContent).toBe("Inspect resource");
});

it("keeps a viewport-bounded token-styled dialog with an accessible close button", async () => {
  await act(async () => root.render(createElement(Modal, {
    title: "Plugin settings", className: "fixture-dialog", onClose: close,
    children: createElement("input", { "aria-label": "Setting" }),
  })));
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.classList.contains("husk-dialog")).toBe(true);
  expect(dialog.classList.contains("fixture-dialog")).toBe(true);
  expect(dialog.className).toContain("max-h-[calc(100dvh-32px)]");
  expect(dialog.className).toContain("max-w-[calc(100vw-32px)]");
  expect(dialog.className).toContain("shadow-[var(--elev-2)]");
  expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
  expect(dialog.querySelector(".husk-modal-body input")).not.toBeNull();
  await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
  expect(close).toHaveBeenCalledOnce();
});

it("retains viewport-bounded width when a caller overrides the maximum width", async () => {
  await act(async () => root.render(createElement(Modal, {
    title: "Port forwards", className: "max-w-md", onClose: close, children: "Test",
  })));
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.className).toContain("max-w-md");
  expect(dialog.className).toContain("w-[min(460px,calc(100vw-32px))]");
});

it("keeps sidebar sheets inside their host without applying floating width or rounded class overrides", async () => {
  sheet = document.createElement("div"); sheet.id = SHEET_HOST_ID; document.body.append(sheet);
  await act(async () => root.render(createElement(SidebarSheetContext.Provider, {
    value: true,
    children: createElement(Modal, { title: "Sidebar settings", className: "floating-only rounded-full", children: "Scoped content" }),
  })));
  const dialog = sheet.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.classList.contains("sidebar-sheet-panel")).toBe(true);
  expect(dialog.className).not.toContain("floating-only");
  expect(dialog.hasAttribute("data-movable")).toBe(false);
  expect(dialog.querySelector(".husk-modal-body")?.classList.contains("flex-1")).toBe(true);
});

it("uses visible, contained scrollbars and shared chrome typography without fixed colors or glows", () => {
  const css = readFileSync(new NodeURL("./Modal.css", import.meta.url), "utf8");
  expect(css).toContain("font-family: var(--font-sans)");
  expect(css).toMatch(/\.husk-modal-body\s*\{[^}]*scrollbar-width: thin/);
  expect(css).toContain("overscroll-behavior: contain");
  expect(css).toMatch(/::-webkit-scrollbar\s*\{[^}]*width: 6px/);
  expect(css).toContain("background: var(--border-2)");
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|scrollbar-width:\s*none|box-shadow:|filter:\s*blur/i);
});
