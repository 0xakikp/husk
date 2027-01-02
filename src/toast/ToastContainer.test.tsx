// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { ToastContainer, keepClearBottom } from "./ToastContainer";
import { dismissToast, type Toast } from "./store";
import { toast } from "./index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement | null = null;
let mounted: Root | null = null;
const ids: string[] = [];
function post(options: Omit<Toast, "id" | "createdAt">) {
  const id = toast({ duration: 0, ...options });
  ids.push(id);
  return id;
}
async function mount() {
  host = document.createElement("div");
  document.body.append(host);
  mounted = createRoot(host);
  await act(async () => mounted!.render(<ToastContainer />));
  return host;
}
afterEach(async () => {
  await act(async () => { for (const id of ids.splice(0)) dismissToast(id); mounted?.unmount(); });
  mounted = null;
  host?.remove();
  host = null;
});

it("mounts announcement channels before arrival and leaves the interactive region out of live updates", async () => {
  const view = await mount();
  const polite = view.querySelector('[role="status"]')!;
  const alert = view.querySelector('[role="alert"]')!;
  expect(polite.getAttribute("aria-live")).toBe("polite");
  const region = view.querySelector(".toast-container")!;
  expect(region.getAttribute("aria-label")).toBe("Notifications");
  expect(region.hasAttribute("aria-live")).toBe(false);
  await act(async () => {
    post({ variant: "error", title: "Upload failed" });
    post({ variant: "success", title: "Saved" });
  });
  expect(alert.textContent).toContain("Upload failed");
  expect(polite.textContent).toContain("Saved");
});

it("stacks only related routine items and keeps their live announcements and Undo targets independent", async () => {
  const view = await mount();
  const older = vi.fn(), latest = vi.fn();
  const related = { variant: "info" as const, group: "term-close", detail: "2 min", icon: "terminal" as const, message: "Available for two minutes. Press the shortcut to restore." };
  await act(async () => {
    post({ ...related, title: "First closed", action: { label: "Undo", onClick: older } });
    post({ ...related, title: "Second closed", action: { label: "Undo", onClick: latest } });
    post({ ...related, title: "Warning remains visible", variant: "warning" });
    post({ ...related, title: "Error remains visible", variant: "error" });
    post({ title: "Independent success", variant: "success" });
  });
  const card = (title: string) => view.querySelector<HTMLElement>(`.toast[aria-label="${title}"]`);
  const count = () => view.querySelector<HTMLButtonElement>(".toast-count")!;
  expect(card("First closed")).toBeNull();
  for (const name of ["Second closed", "Warning remains visible", "Error remains visible", "Independent success"]) expect(card(name)).not.toBeNull();
  expect(count().textContent).toBe("+1");
  const announced = view.querySelector('[role="status"]')!.firstElementChild;
  expect(announced?.textContent).toContain("First closed. Available for two minutes. Press the shortcut to restore. Undo");
  await act(async () => count().click());
  expect(count().getAttribute("aria-expanded")).toBe("true");
  expect(view.querySelector('[role="status"]')!.firstElementChild).toBe(announced);
  const undo = card("First closed")!.querySelector<HTMLButtonElement>(".toast-action")!;
  await act(async () => undo.focus());
  await act(async () => undo.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(card("First closed")).toBeNull();
  expect(document.activeElement).toBe(count());
  await act(async () => count().click());
  await act(async () => card("First closed")!.querySelector<HTMLButtonElement>(".toast-action")!.click());
  expect(older).toHaveBeenCalledTimes(1);
  expect(latest).not.toHaveBeenCalled();
  expect(view.querySelector(".toast-count")).toBeNull();
  const detail = card("Second closed")!.querySelector<HTMLButtonElement>(".toast-detail")!;
  expect(card("Second closed")!.querySelector<HTMLElement>(".toast-msg")?.hidden).toBe(true);
  await act(async () => detail.click());
  expect(detail.getAttribute("aria-expanded")).toBe("true");
  expect(card("Second closed")!.querySelector<HTMLElement>(".toast-msg")?.hidden).toBe(false);
});

it("keeps a focused earlier action usable when another member arrives, then returns focus after expiry", async () => {
  const view = await mount();
  const outside = document.createElement("button");
  document.body.append(outside);
  try {
    const related = { variant: "success" as const, group: "operation", action: { label: "Undo", onClick: vi.fn() } };
    let first = "", second = "";
    await act(async () => { first = post({ ...related, title: "Earlier" }); });
    outside.focus();
    const action = view.querySelector<HTMLButtonElement>(".toast-action")!;
    await act(async () => action.focus());
    await act(async () => { second = post({ ...related, title: "Latest" }); });
    expect(view.querySelector(".toast-count")?.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(action);
    await act(async () => dismissToast(first));
    // Focus stays in the region, but never on the other notification's Undo.
    expect(document.activeElement).toBe(view.querySelector(".toast-close"));
    expect(related.action.onClick).not.toHaveBeenCalled();
    await act(async () => dismissToast(second));
    expect(document.activeElement).toBe(outside);
  } finally { outside.remove(); }
});

it("gives warnings and errors time to be read, and keeps explicit durations", async () => {
  vi.useFakeTimers();
  try {
    const view = await mount();
    const add = (options: Omit<Toast, "id" | "createdAt">) => { ids.push(toast(options)); };
    await act(async () => {
      add({ title: "Copied", variant: "success" });
      add({ title: "Check the host", variant: "warning" });
      add({ title: "Could not save", variant: "error" });
      add({ title: "Stays", variant: "error", duration: 0 });
      add({ title: "Brief", variant: "error", duration: 3000 });
    });
    const shown = () => [...view.querySelectorAll(".toast")].map((card) => card.getAttribute("aria-label")).reverse();
    await act(async () => { vi.advanceTimersByTime(4000); });
    expect(shown()).toEqual(["Check the host", "Could not save", "Stays"]);
    await act(async () => { vi.advanceTimersByTime(4000); });
    expect(shown()).toEqual(["Could not save", "Stays"]);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(shown()).toEqual(["Stays"]);
  } finally { vi.useRealTimers(); }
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

it("keeps clear of the composers, command follow-up controls and the outline's workflow button", () => {
  // These surfaces carry the marker the stack measures; without it a
  // notification would sit over a message being written or a primary action.
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  expect(source("../terminal/TerminalAiComposer.tsx")).toContain('<div className="wb-composer" data-keep-clear="" data-field="">');
  expect(source("../terminal/CommandFollowupBar.tsx")).toContain('<div className="composer-followup" data-keep-clear="" aria-label="Command follow-up">');
  expect(source("../ai/ChatWindow.tsx")).toContain('<div className="popout-input" data-keep-clear="" data-field="">');
  expect(source("../outline/SessionOutline.tsx")).toContain('<footer className="session-outline-foot" data-keep-clear="">');
});
