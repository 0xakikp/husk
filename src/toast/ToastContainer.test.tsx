// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { ToastContainer, keepClearBottom } from "./ToastContainer";
import { dismissToast } from "./store";
import { toast } from "./index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement | null = null;
afterEach(() => { host?.remove(); host = null; });

it("keeps a polite live region mounted and announces errors as alerts", async () => {
  host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<ToastContainer />));
  const region = host.querySelector(".toast-container");
  expect(region?.getAttribute("aria-live")).toBe("polite");
  expect(region?.getAttribute("aria-label")).toBe("Notifications");
  await act(async () => { toast({ variant: "error", title: "Upload failed" }); toast({ variant: "success", title: "Saved" }); });
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Upload failed");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Saved");
  await act(async () => root.unmount());
});

it("lifts the stack above a composer in its column, and only then", () => {
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width });
  // Ask Glyph docked at the right: its composer spans the stack's column.
  expect(keepClearBottom({ left: 924, right: 1264 }, 800, [box(880, 640, 380, 140)])).toBe(168);
  // A composer in another column, or high in the window, leaves the stack alone.
  expect(keepClearBottom({ left: 924, right: 1264 }, 800, [box(100, 640, 500, 140)])).toBe(16);
  expect(keepClearBottom({ left: 924, right: 1264 }, 800, [box(900, 100, 300, 140)])).toBe(16);
  expect(keepClearBottom({ left: 924, right: 1264 }, 800, [])).toBe(16);
});

it("measures the marked composers when a toast arrives", async () => {
  host = document.createElement("div");
  document.body.append(host);
  const composer = document.createElement("div");
  composer.setAttribute("data-keep-clear", "");
  document.body.append(composer);
  const width = window.innerWidth;
  const height = window.innerHeight;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const box = this === composer ? { left: width - 424, top: height - 168, width: 424, height: 160 } : { left: 0, top: 0, width: 0, height: 0 };
    return { ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top, toJSON: () => ({}) } as DOMRect;
  });
  const root = createRoot(host);
  let id = "";
  try {
    await act(async () => root.render(<ToastContainer />));
    await act(async () => { id = toast({ variant: "info", title: "Saved" }); });
    expect(host.querySelector<HTMLElement>(".toast-container")!.style.getPropertyValue("--toast-bottom")).toBe("176px");
  } finally {
    await act(async () => dismissToast(id));
    await act(async () => root.unmount());
    composer.remove();
  }
});

it("keeps clear of both composers and the outline's workflow button", () => {
  // These surfaces carry the marker the stack measures; without it a
  // notification would sit over a message being written or a primary action.
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  expect(source("../terminal/TerminalAiComposer.tsx")).toContain('<div className="wb-composer" data-keep-clear="" data-field="">');
  expect(source("../ai/ChatWindow.tsx")).toContain('<div className="popout-input" data-keep-clear="" data-field="">');
  expect(source("../outline/SessionOutline.tsx")).toContain('<footer className="session-outline-foot" data-keep-clear="">');
});
