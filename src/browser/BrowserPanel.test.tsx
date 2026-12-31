// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  create: vi.fn(), close: vi.fn(), closeAll: vi.fn(), bounds: vi.fn(), visible: vi.fn(), zoom: vi.fn(), navigate: vi.fn(),
  go: vi.fn(), state: vi.fn(), console: vi.fn(), openUrl: vi.fn(), localCheck: vi.fn(),
  listeners: { load: [] as ((label: string, url: string, phase: string) => void)[], blocked: [] as ((notice: unknown) => void)[] },
}));
vi.mock("./client", () => ({
  browserCreate: native.create,
  browserClose: native.close,
  browserCloseAll: native.closeAll,
  browserSetBounds: native.bounds,
  browserSetVisible: native.visible,
  browserSetZoom: native.zoom,
  browserNavigate: native.navigate,
  browserGo: native.go,
  browserState: native.state,
  browserConsole: native.console,
  browserLocalCheck: native.localCheck,
  browserDetach: vi.fn(), browserRestore: vi.fn(), browserFocusWindow: vi.fn(), browserResizeWindow: vi.fn(),
  onBrowserLoad: vi.fn(async (cb: (label: string, url: string, phase: string) => void) => { native.listeners.load.push(cb); return () => {}; }),
  onBrowserTitle: vi.fn(async () => () => {}),
  onBrowserBlocked: vi.fn(async (cb: (notice: unknown) => void) => { native.listeners.blocked.push(cb); return () => {}; }),
  onBrowserRestored: vi.fn(async () => () => {}),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: native.openUrl }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("../ports/api", () => ({ listPorts: vi.fn(async () => []) }));
vi.mock("../fs", () => ({ homeDir: vi.fn(async () => "/home/fixture") }));
vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));

import { BrowserPanel, overlapsAny, type SurfacePlacement } from "./BrowserPanel";
import { getPreviews, openPreview, resetPreviewStoreForTests, setViewport, type Preview } from "./previewStore";
import { resetPreviewNativeForTests } from "./previewNative";

let host: HTMLDivElement;
let root: Root;

const opened = (url: string) => ({ url, local: null, removedCredentials: false });

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  resetPreviewStoreForTests();
  resetPreviewNativeForTests();
  native.listeners.load = [];
  native.listeners.blocked = [];
  for (const fn of [native.create, native.close, native.closeAll, native.bounds, native.visible, native.zoom, native.navigate, native.go, native.state, native.console, native.openUrl, native.localCheck]) fn.mockReset();
  native.create.mockImplementation(async (_label: string, url: string) => opened(url));
  native.navigate.mockImplementation(async (_label: string, url: string) => opened(url));
  native.state.mockResolvedValue({ url: null, canGoBack: false, canGoForward: false, loading: true, known: true });
  native.console.mockResolvedValue({ entries: [], dropped: 0 });
  for (const fn of [native.close, native.closeAll, native.bounds, native.visible, native.zoom, native.go, native.openUrl]) fn.mockResolvedValue(undefined);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({
    x: 10, y: 20, width: 800, height: 600, top: 20, left: 10, right: 810, bottom: 620, toJSON: () => ({}),
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

function preview(id: string): Preview {
  return getPreviews().find((item) => item.id === id)!;
}

async function render(id: string, placement: SurfacePlacement = "tab", extra: Partial<Parameters<typeof BrowserPanel>[0]> = {}) {
  await act(async () => root.render(
    <BrowserPanel preview={preview(id)} placement={placement} occluded={false} onOpenPreview={extra.onOpenPreview ?? vi.fn()} onClose={vi.fn()} {...extra} />,
  ));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

describe("a preview surface", () => {
  it("loads nothing for a new preview until an address is chosen", async () => {
    const id = openPreview({ kind: "start" })!;
    await render(id);
    expect(native.create).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Nothing loads until you do.");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Address"]')!.value).toBe("");
  });

  it("loads a restored preview only once it is shown", async () => {
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" })!;
    await render(id, "parked");
    expect(native.create).not.toHaveBeenCalled();
    await render(id, "tab");
    await vi.waitFor(() => expect(native.create).toHaveBeenCalledTimes(1));
    const [label, url, rect] = native.create.mock.calls[0];
    expect(label).toMatch(new RegExp(`^husk-browser-${id}-\\d+$`));
    expect(url).toBe("http://localhost:5173/");
    expect(rect).toEqual({ x: 10, y: 20, width: 800, height: 600 });
  });

  it("places the page in native points at Glyph's own zoom, and the page at its own size", async () => {
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" })!;
    await render(id, "tab", { uiZoom: 1.5 });
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    expect(native.create.mock.calls[0][2]).toEqual({ x: 15, y: 30, width: 1200, height: 900 });
    expect(native.zoom).not.toHaveBeenCalled();
  });

  it("hides the page while a menu or dialog overlaps it, and only then", async () => {
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" })!;
    await render(id);
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    const label = native.create.mock.calls[0][0];
    await render(id, "tab", { overlays: [{ left: 0, top: 0, right: 100, bottom: 100 }] });
    await vi.waitFor(() => expect(native.visible).toHaveBeenLastCalledWith(label, false));
    await render(id, "tab", { overlays: [{ left: 900, top: 0, right: 1000, bottom: 100 }] });
    await vi.waitFor(() => expect(native.visible).toHaveBeenLastCalledWith(label, true));
    expect(overlapsAny({ left: 0, top: 0, right: 10, bottom: 10 }, [{ left: 10, top: 0, right: 20, bottom: 10 }])).toBe(false);
  });

  it("ignores native events from any other page", async () => {
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" })!;
    await render(id);
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    await act(async () => {
      for (const cb of native.listeners.load) cb("husk-browser-other-1", "https://example.invalid/phish", "started");
      for (const cb of native.listeners.blocked) cb({ label: "husk-browser-other-1", reason: "popup", url: "https://example.invalid/", name: null });
    });
    expect(preview(id).source).toEqual({ kind: "web", url: "http://localhost:5173/" });
    expect(host.textContent).not.toContain("example.invalid");
  });

  it("says when nothing answered, instead of showing a blank page", async () => {
    native.state.mockResolvedValue({ url: null, canGoBack: false, canGoForward: false, loading: false, known: true });
    vi.spyOn(Date, "now").mockReturnValue(1_000);
    const id = openPreview({ kind: "web", url: "http://127.0.0.1:9/" })!;
    await render(id);
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    vi.spyOn(Date, "now").mockReturnValue(5_000);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1100)); });
    expect(host.textContent).toContain("Nothing loaded from 127.0.0.1:9.");
    expect(native.visible).toHaveBeenLastCalledWith(native.create.mock.calls[0][0], false);
  });

  it("offers a blocked popup as a new preview, never a window", async () => {
    const onOpenPreview = vi.fn();
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" })!;
    await render(id, "tab", { onOpenPreview });
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    const label = native.create.mock.calls[0][0];
    await act(async () => { for (const cb of native.listeners.blocked) cb({ label, reason: "popup", url: "https://example.com/docs", name: null }); });
    const button = [...host.querySelectorAll("button")].find((item) => item.textContent === "open as new preview")!;
    await act(async () => button.click());
    expect(onOpenPreview).toHaveBeenCalledWith({ kind: "web", url: "https://example.com/docs" });
    // A download, or Glyph's own interface, is never offered as a preview.
    const offered = () => [...host.querySelectorAll("button")].some((item) => item.textContent === "open as new preview");
    await act(async () => { for (const cb of native.listeners.blocked) cb({ label, reason: "download", url: "https://example.com/r.pdf", name: "r.pdf" }); });
    expect(host.textContent).toContain("No download");
    expect(offered()).toBe(false);
    await act(async () => { for (const cb of native.listeners.blocked) cb({ label, reason: "glyph", url: "http://localhost:1430/", name: null }); });
    expect(offered()).toBe(false);
  });

  it("offers a local page's blocked window only for a file in its own folder", async () => {
    const onOpenPreview = vi.fn();
    // Glyph shows a folder in the home folder with ~; the scope is the real one.
    const id = openPreview({ kind: "local", path: "/home/fixture/site/index.html" })!;
    native.create.mockResolvedValueOnce({ url: "file:///home/fixture/site/index.html", local: { name: "index.html", folder: "~/site" }, removedCredentials: false });
    await render(id, "tab", { onOpenPreview });
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    const label = native.create.mock.calls[0][0];
    expect(host.textContent).toContain("Reads only the files in ~/site.");
    const offer = () => [...host.querySelectorAll("button")].find((item) => item.textContent === "open as new preview");
    const blocked = (url: string) => act(async () => { for (const cb of native.listeners.blocked) cb({ label, reason: "popup", url, name: null }); });
    await blocked("file:///home/fixture/elsewhere/notes.html");
    expect(host.textContent).toContain("Blocked window");
    expect(offer()).toBeUndefined();
    await blocked("file:///home/fixture/site-copy/page.html");
    expect(offer()).toBeUndefined();
    await blocked("file:///home/fixture/site/about.html");
    await act(async () => offer()!.click());
    expect(onOpenPreview).toHaveBeenCalledExactlyOnceWith({ kind: "local", path: "/home/fixture/site/about.html" });
    // A link onto the web never loads in the local preview; it can open as a web preview of its own.
    await act(async () => { for (const cb of native.listeners.blocked) cb({ label, reason: "leaves-local", url: "https://example.com/docs", name: null }); });
    await act(async () => offer()!.click());
    expect(onOpenPreview).toHaveBeenLastCalledWith({ kind: "web", url: "https://example.com/docs" });
    await act(async () => { for (const cb of native.listeners.blocked) cb({ label, reason: "outside-folder", url: "file:///home/fixture/elsewhere/notes.html", name: null }); });
    expect(offer()).toBeUndefined();
  });

  it("lists the page's console and what Glyph refused, counting only the page's own errors", async () => {
    native.console.mockResolvedValueOnce({ entries: [{ level: "error", text: "Uncaught Error: fixture button", at: 1 }], dropped: 0 });
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" })!;
    await render(id);
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    const label = native.create.mock.calls[0][0];
    // An iframe on data: is the page's own plumbing: no banner, only a line.
    await act(async () => { for (const cb of native.listeners.blocked) cb({ label, reason: "scheme", url: "data:", name: null }); });
    expect(host.querySelector('[role="status"]')).toBeNull();
    await act(async () => { for (const cb of native.listeners.blocked) cb({ label, reason: "popup", url: "https://example.com/", name: null }); });
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Blocked window");
    const toggle = host.querySelector<HTMLButtonElement>('button[aria-label="Console"]')!;
    await act(async () => toggle.click());
    await vi.waitFor(() => expect(host.textContent).toContain("Uncaught Error: fixture button"));
    const rows = [...host.querySelectorAll<HTMLElement>(".browser-console li")];
    expect(rows.map((row) => row.dataset.source).sort()).toEqual(["glyph", "glyph", "page"]);
    expect(rows.find((row) => row.dataset.source === "glyph")!.textContent).toMatch(/^glyph.*data:/);
    expect(host.querySelector(".browser-console-counts")!.textContent).toBe("1 error · 0 warnings");
  });

  it("hands only web addresses, without credentials, to the system browser", async () => {
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" })!;
    native.create.mockResolvedValueOnce(opened("http://user:pw@localhost:5173/"));
    await render(id);
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    const external = host.querySelector<HTMLButtonElement>('button[aria-label="Open in system browser"]')!;
    await act(async () => external.click());
    expect(native.openUrl).toHaveBeenCalledWith("http://localhost:5173/");
    const local = openPreview({ kind: "local", path: "/site/index.html" })!;
    native.create.mockResolvedValueOnce({ url: "file:///site/index.html", local: { name: "index.html", folder: "/site" }, removedCredentials: false });
    await act(async () => root.unmount());
    root = createRoot(host);
    await render(local);
    await vi.waitFor(() => expect(native.create).toHaveBeenCalledTimes(2));
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Open in system browser"]')!.disabled).toBe(true);
    expect(host.textContent).toContain("Reads only the files in /site.");
  });

  it("opens a typed address in this preview and keeps a quick preview", async () => {
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" }, { quick: true })!;
    await render(id);
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Address"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "localhost:3000");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => input.form!.requestSubmit());
    expect(preview(id)).toMatchObject({ quick: false, source: { kind: "web", url: "http://localhost:3000" }, sourceVersion: 1 });
    await render(id);
    await vi.waitFor(() => expect(native.navigate).toHaveBeenCalledWith(native.create.mock.calls[0][0], "http://localhost:3000"));
  });

  it("applies a custom size typed in either field on Enter", async () => {
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" })!;
    setViewport(id, { preset: "custom", width: 1000, height: 640 });
    await render(id);
    const type = async (label: string, value: string) => {
      const input = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
      await render(id);
    };
    await type("Viewport height", "700");
    expect(preview(id).viewport).toEqual({ preset: "custom", width: 1000, height: 700 });
    await type("Viewport width", "1333");
    expect(preview(id).viewport).toEqual({ preset: "custom", width: 1333, height: 700 });
    expect(host.textContent).toContain("1333 × 700, shown at 60%.");
    // Too large even at the minimum scale: the bar says the page lays out smaller.
    await type("Viewport width", "7680");
    expect(host.textContent).toContain("7680 × 700 does not fit here even at 25%, so the page lays out smaller than that.");
  });

  it("closes its page when the preview closes", async () => {
    const id = openPreview({ kind: "web", url: "http://localhost:5173/" })!;
    await render(id);
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    const label = native.create.mock.calls[0][0];
    await act(async () => root.unmount());
    await vi.waitFor(() => expect(native.close).toHaveBeenCalledWith(label));
    root = createRoot(host);
  });
});
